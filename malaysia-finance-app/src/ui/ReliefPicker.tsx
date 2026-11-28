import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import type { ReliefDef } from '@/data/tax/types';
import { reliefLabel } from '@/i18n/content';
import { t } from '@/i18n/t';
import { AppText } from './AppText';
import { PressableScale } from './PressableScale';
import { Sheet } from './Sheet';
import { controlHeight, fontFamily, radius } from './theme';
import { useTheme } from './useTheme';

type Props = {
  reliefs: ReliefDef[];
  value: string | null;
  onChange: (reliefId: string | null) => void;
  compact?: boolean;
  sideBySide?: boolean;
};

/** A field that opens a searchable list of tax reliefs; "No tax relief" clears the choice. */
export function ReliefPicker({ reliefs, value, onChange, compact = false, sideBySide = false }: Props) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = reliefs.find((r) => r.id === value);
  const text = search.trim().toLowerCase();
  const shown = text === '' ? reliefs : reliefs.filter((r) => reliefLabel(r).toLowerCase().includes(text) || r.id.includes(text));

  const close = () => {
    setOpen(false);
    setSearch('');
  };
  const choose = (id: string | null) => {
    onChange(id);
    close();
  };

  const row = { paddingVertical: 14, paddingHorizontal: 4 } as const;
  return (
    <>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={t('relief.field')}
        accessibilityState={{ expanded: open }}
        accessibilityValue={{ text: selected ? reliefLabel(selected) : t('relief.valueNone') }}
        onPress={() => setOpen(true)}
        style={{
          minHeight: compact || sideBySide ? 44 : controlHeight,
          borderRadius: radius.control,
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: c.control,
          paddingHorizontal: 14,
          paddingVertical: 10,
          flexDirection: sideBySide ? 'row' : 'column',
          alignItems: sideBySide ? 'center' : undefined,
          gap: sideBySide ? 8 : undefined,
          justifyContent: 'center',
        }}
      >
        {sideBySide ? <AppText variant="smallStrong" style={{ flex: 1 }}>{t('relief.field')}</AppText> : null}
        <AppText style={sideBySide ? { maxWidth: '52%', flexShrink: 1 } : undefined} variant="bodyStrong" tone={selected ? 'text' : 'muted'} numberOfLines={sideBySide ? 1 : compact ? 2 : undefined}>
          {selected ? reliefLabel(selected) : t('relief.valueNone')}
        </AppText>
        {sideBySide ? <Ionicons name="chevron-down" size={16} color={c.muted} /> : null}
      </PressableScale>
      <Sheet visible={open} title={t('relief.pick')} onClose={close}>
        <TextInput
          accessibilityLabel={t('relief.search')}
          value={search}
          onChangeText={setSearch}
          placeholder={t('relief.search')}
          placeholderTextColor={c.muted}
          autoCapitalize="none"
          style={{
            height: controlHeight,
            borderRadius: radius.control,
            backgroundColor: c.ground,
            paddingHorizontal: 14,
            color: c.text,
            fontFamily: fontFamily.medium,
            fontSize: 16,
          }}
        />
        <View>
            <PressableScale accessibilityRole="button" onPress={() => choose(null)} style={row}>
              <AppText variant="bodyStrong" tone="muted">
                {t('relief.none')}
              </AppText>
            </PressableScale>
            {shown.map((r) => (
              <PressableScale key={r.id} accessibilityRole="button" onPress={() => choose(r.id)} style={row}>
                <AppText variant="body" tone={r.id === value ? 'accent' : 'text'}>
                  {reliefLabel(r)}
                </AppText>
              </PressableScale>
            ))}
        </View>
      </Sheet>
    </>
  );
}
