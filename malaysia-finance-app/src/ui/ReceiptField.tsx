import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { pickReceipt, type ReceiptSource } from '@/receipts';
import { formatBytes, MAX_RECEIPT_BYTES, ReceiptError } from '@/receiptKind';
import { t } from '@/i18n/t';
import { AppText } from './AppText';
import { Button } from './Button';
import { PressableScale } from './PressableScale';
import { ReceiptPreview } from './ReceiptPreview';
import { radius } from './theme';
import { useTheme } from './useTheme';
import { ReceiptFile, ReceiptMissing, useReceipt } from './useReceipt';

type Props = {
  /** Stored picture uri, or null when none. */
  uri: string | null;
  onChange: (uri: string | null) => void;
  compact?: boolean;
  disabled?: boolean;
  onPickingChange?: (picking: boolean) => void;
  /** Grows to fill its parent, with a large preview or an empty drop area. For wide screens. */
  fill?: boolean;
};

/** Attach a receipt: take a photo or choose one; shows the picture once attached. */
export function ReceiptField({ uri, onChange, compact = false, fill = false, disabled = false, onPickingChange }: Props) {
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const receipt = useReceipt(uri);

  async function pick(source: ReceiptSource) {
    if (busy || disabled) return;
    setBusy(true);
    onPickingChange?.(true);
    setError(null);
    try {
      const picked = await pickReceipt(source);
      if (picked) {
        setExpanded(false);
        onChange(picked);
      }
    } catch (e) {
      if (e instanceof ReceiptError) {
        setError(e.code === 'tooLarge' ? t('receipt.tooLarge', { max: formatBytes(MAX_RECEIPT_BYTES) }) : t('receipt.unsupported'));
      } else setError(t('receipt.failed'));
    } finally {
      setBusy(false);
      onPickingChange?.(false);
    }
  }

  const buttons = (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button title={t('receipt.take')} variant="secondary" compact={compact} disabled={busy || disabled} onPress={() => pick('camera')} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title={t('receipt.choose')} variant="secondary" compact={compact} disabled={busy || disabled} onPress={() => pick('library')} />
        </View>
      </View>
      <Button title={t('receipt.file')} variant="secondary" compact={compact} disabled={busy || disabled} onPress={() => pick('file')} />
    </View>
  );
  const errorText = error ? (
    <AppText variant="small" tone="muted" accessibilityRole="alert">
      {error}
    </AppText>
  ) : null;
  const preview = <ReceiptPreview uri={previewing && receipt.uri ? receipt.uri : null} onClose={() => setPreviewing(false)} />;

  if (fill && !uri) {
    return (
      <View style={{ gap: 8 }}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={t('receipt.attach')}
          accessibilityState={{ expanded, disabled: busy || disabled }}
          disabled={busy || disabled}
          onPress={() => setExpanded((open) => !open)}
          style={{ minHeight: 44, borderRadius: radius.control, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.accentSoft }}
        >
          <Ionicons name="attach-outline" size={20} color={c.accentInk} accessible={false} />
          <AppText variant="bodyStrong" color={c.accentInk} style={{ flex: 1 }}>{t('receipt.attach')}</AppText>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={c.accentInk} accessible={false} />
        </PressableScale>
        {expanded ? buttons : null}
        {expanded ? errorText : null}
      </View>
    );
  }

  if (fill && uri) {
    return (
      <View style={{ flexGrow: 1, gap: compact ? 8 : 12 }}>
        <AppText variant="eyebrow" tone="muted">{t('expense.receipt')}</AppText>
        {receipt.uri && !receipt.isImage ? (
          <View style={{ flexGrow: 1, minHeight: compact ? 72 : 96, flexDirection: 'row' }}>
            <ReceiptFile stored={uri} compact={compact} />
          </View>
        ) : receipt.uri ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('receipt.view')}
            onPress={() => setPreviewing(true)}
            style={{ flexGrow: 1, minHeight: compact ? 140 : 200, borderRadius: radius.control, backgroundColor: c.ground, overflow: 'hidden' }}
          >
            <Image
              source={{ uri: receipt.uri }}
              accessibilityLabel={t('expense.receipt')}
              resizeMode="contain"
              style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
            />
          </Pressable>
        ) : (
          <View style={{ flexGrow: 1, minHeight: compact ? 140 : 200, flexDirection: 'row' }}>
            {receipt.missing ? <ReceiptMissing compact={compact} /> : null}
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong">{t('receipt.attached')}</AppText>
            <AppText variant="small" tone="muted">
              {receipt.missing ? t('receipt.elsewhereHint') : receipt.isImage ? t('receipt.tapToView') : t('receipt.tapToOpen')}
            </AppText>
          </View>
          <Button title={t('receipt.remove')} variant="secondary" compact={compact} disabled={disabled} onPress={() => onChange(null)} />
        </View>
        {preview}
      </View>
    );
  }

  return (
    <View style={{ gap: compact ? 4 : 8 }}>
      <AppText variant="eyebrow" tone="muted">{t('expense.receipt')}</AppText>
      {uri ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {receipt.uri && !receipt.isImage ? (
            <View style={{ flex: 1, flexDirection: 'row' }}>
              <ReceiptFile stored={uri} compact />
            </View>
          ) : (
          /* Tap the photo, or its label, to see it full screen. */
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('receipt.view')}
            disabled={!receipt.uri}
            onPress={() => setPreviewing(true)}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            {receipt.uri ? (
              <Image
                source={{ uri: receipt.uri }}
                accessibilityLabel={t('expense.receipt')}
                style={{ width: compact ? 44 : 64, height: compact ? 44 : 64, borderRadius: radius.sm }}
              />
            ) : (
              <View style={{ width: compact ? 44 : 64, height: compact ? 44 : 64 }}>
                {receipt.missing ? <ReceiptMissing compact /> : null}
              </View>
            )}
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">{t('receipt.attached')}</AppText>
              <AppText variant="small" tone={receipt.missing ? 'muted' : 'accent'}>
                {receipt.missing ? t('receipt.elsewhere') : t('receipt.view')}
              </AppText>
            </View>
          </Pressable>
          )}
          <Button title={t('receipt.remove')} variant="secondary" compact={compact} disabled={disabled} onPress={() => onChange(null)} />
        </View>
      ) : (
        <>
          {buttons}
          {errorText}
        </>
      )}
      {preview}
    </View>
  );
}
