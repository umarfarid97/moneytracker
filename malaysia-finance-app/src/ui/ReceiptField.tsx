import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { pickReceipt, type ReceiptSource } from '@/receipts';
import { formatBytes, MAX_RECEIPT_BYTES, ReceiptError } from '@/receiptKind';
import { t } from '@/i18n/t';
import { AppText } from './AppText';
import { Button } from './Button';
import { ReceiptPreview } from './ReceiptPreview';
import { Sheet } from './Sheet';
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
  /** Opens the attachment options in a popup. */
  popup?: boolean;
};

/** Attach a receipt: take a photo or choose one; shows the picture once attached. */
export function ReceiptField({ uri, onChange, compact = false, popup = false, disabled = false, onPickingChange }: Props) {
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const receipt = useReceipt(uri);

  async function pick(source: ReceiptSource, dismiss?: () => void) {
    if (busy || disabled) return;
    setBusy(true);
    onPickingChange?.(true);
    setError(null);
    try {
      const picked = await pickReceipt(source);
      if (picked) {
        dismiss?.();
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

  const buttons = (dismiss?: () => void) => (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button title={t('receipt.take')} variant="secondary" compact={compact} disabled={busy || disabled} onPress={() => pick('camera', dismiss)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title={t('receipt.choose')} variant="secondary" compact={compact} disabled={busy || disabled} onPress={() => pick('library', dismiss)} />
        </View>
      </View>
      <Button title={t('receipt.file')} variant="secondary" compact={compact} disabled={busy || disabled} onPress={() => pick('file', dismiss)} />
    </View>
  );
  const errorText = error ? (
    <AppText variant="small" tone="muted" accessibilityRole="alert">
      {error}
    </AppText>
  ) : null;
  const preview = <ReceiptPreview uri={previewing && receipt.uri ? receipt.uri : null} onClose={() => setPreviewing(false)} />;

  return (
    <View style={{ gap: compact ? 4 : 8 }}>
      {popup ? (
        <>
          <Button
            title={t(uri ? 'receipt.replace' : 'receipt.attach')}
            variant="secondary"
            compact
            disabled={busy || disabled}
            onPress={() => setPickerOpen(true)}
          />
          <Sheet title={t('receipt.attach')} visible={pickerOpen} onClose={() => setPickerOpen(false)}>
            {(dismiss) => (
              <View testID="receipt-picker" style={{ gap: 8 }}>
                {buttons(dismiss)}
                {errorText}
              </View>
            )}
          </Sheet>
        </>
      ) : (
        <AppText variant="eyebrow" tone="muted">{t('expense.receipt')}</AppText>
      )}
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
      ) : !popup ? (
        <>
          {buttons()}
          {errorText}
        </>
      ) : null}
      {preview}
    </View>
  );
}
