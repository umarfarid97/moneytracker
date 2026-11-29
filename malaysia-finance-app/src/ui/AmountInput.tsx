import { useState } from 'react';
import { Platform, TextInput, View, type TextStyle } from 'react-native';
import { parseRM, type Sen } from '@/domain/money';
import { t } from '@/i18n/t';
import { AppText } from './AppText';
import { sanitizeNumber } from './numeric';
import { elevation, fontFamily, formRow, radius } from './theme';
import { useTheme } from './useTheme';

/** Browsers draw their own focus ring inside the field; the field's border shows focus instead. */
const NO_WEB_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as TextStyle;

type Props = {
  label: string;
  value: string;
  /** Called on every edit with the text and the parsed amount (null when empty or invalid). */
  onChange: (text: string, sen: Sen | null) => void;
  autoFocus?: boolean;
  /** Treats the last two typed digits as sen. */
  impliedCents?: boolean;
  compact?: boolean;
  /** A bigger field for wide screens, where the amount leads the form. */
  large?: boolean;
  highlighted?: boolean;
  /** Greyed hint in the empty field; defaults to the standard 0.00 hint. */
  placeholder?: string;
  /** Marks the label with a red asterisk. */
  required?: boolean;
  /** A flat form field like the other inputs in a form: 50 high, thin border, no shadow, a label in the form's style. */
  plain?: boolean;
  sideBySide?: boolean;
  grouped?: boolean;
};

export function AmountInput({ label, value, onChange, autoFocus, impliedCents = false, compact = false, large = false, highlighted = false, placeholder, required = false, plain = false, sideBySide = false, grouped = false }: Props) {
  const { c, scheme } = useTheme();
  const [focused, setFocused] = useState(false);
  const invalid = value.trim() !== '' && parseRM(value) === null;
  return (
    <View style={{ gap: compact ? 4 : 8 }}>
      <View style={sideBySide ? [formRow(invalid ? c.negative : focused ? c.accent : c.control), grouped ? { borderColor: invalid ? c.negative : 'transparent', paddingHorizontal: 0 } : null] : { gap: compact ? 4 : 8 }}>
        {plain ? (
          <AppText variant="smallStrong" style={sideBySide ? { flex: 2 } : undefined}>
            {label}
            {required ? <AppText variant="smallStrong" color={c.negative}> *</AppText> : null}
          </AppText>
        ) : (
          <AppText variant="eyebrow" tone="muted">
            {label}
            {required ? <AppText variant="eyebrow" color={c.negative}> *</AppText> : null}
          </AppText>
        )}
        <View
          style={[
            {
              flex: sideBySide ? 3 : undefined,
              minWidth: 0,
              height: sideBySide ? 46 : plain ? 50 : large ? 88 : compact ? 56 : 64,
              borderRadius: plain ? radius.control : radius.control + 2,
              backgroundColor: highlighted ? c.accentSoft : c.surface,
              borderWidth: sideBySide ? 0 : plain ? 1 : 1.5,
              borderColor: invalid ? c.negative : focused ? c.accent : highlighted ? c.accentSoft : plain ? c.control : c.border,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: sideBySide ? 0 : 16,
              justifyContent: sideBySide ? 'flex-end' : 'flex-start',
              gap: sideBySide ? 4 : 10,
            },
            plain || highlighted ? null : elevation(scheme),
          ]}
        >
          {sideBySide ? (
            <AppText variant="smallStrong" tone="muted">RM</AppText>
          ) : (
            <View style={{ backgroundColor: c.accentSoft, borderRadius: radius.sm, paddingHorizontal: highlighted ? 0 : 8, paddingVertical: 3 }}>
              <AppText variant={highlighted ? 'bodyStrong' : 'smallStrong'} color={c.accentInk}>RM</AppText>
            </View>
          )}
          <TextInput
            accessibilityLabel={label}
            autoFocus={autoFocus}
            value={value}
            onChangeText={(raw) => {
              if (impliedCents) {
                const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
                const padded = digits.padStart(3, '0');
                const text = digits === '' ? '' : `${padded.slice(0, -2)}.${padded.slice(-2)}`;
                onChange(text, parseRM(text));
                return;
              }
              const text = sanitizeNumber(raw);
              onChange(text, parseRM(text));
            }}
            keyboardType={impliedCents ? 'number-pad' : 'decimal-pad'}
            inputMode={impliedCents ? 'numeric' : 'decimal'}
            placeholder={placeholder ?? t('amount.placeholder')}
            placeholderTextColor={plain || highlighted ? c.muted : c.control}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={[{ minWidth: 0, color: c.text, fontFamily: plain ? fontFamily.medium : fontFamily.bold, fontSize: plain ? 16 : large ? 40 : compact ? 26 : 28, fontVariant: ['tabular-nums'] }, sideBySide
              ? { flexShrink: 1, width: Math.max(4, value.length, placeholder?.length ?? 0) * 10, textAlign: 'right' }
              : { flex: 1 }, NO_WEB_OUTLINE]}
          />
        </View>
      </View>
      {invalid ? (
        <AppText variant="small" tone="negative">
          {t('amount.invalid')}
        </AppText>
      ) : null}
    </View>
  );
}
