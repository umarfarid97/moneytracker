import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { OnHeroContext } from './AppText';
import { cardChrome, cardRadius, type Hero } from './theme';
import { useTheme } from './useTheme';

/** `hero` is kept so each tab can still name its card; every hero now looks the same. */
type Props = { children: ReactNode; hero?: Hero; gradient?: readonly [string, string]; style?: StyleProp<ViewStyle> };

/**
 * Summary card at the top of a tab: a large white card with a soft shadow and a big blue figure (Classic), or a
 * sage-green gradient with dark ink (Dark green).
 */
export function HeroCard({ children, gradient, style }: Props) {
  const { c, scheme } = useTheme();
  const colors = gradient ?? c.heroGradient;
  if (colors) {
    return (
      <View style={[{ borderRadius: cardRadius(), overflow: 'hidden', padding: 22 }, style]}>
        <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <OnHeroContext.Provider value={Boolean(c.heroGradient)}>{children}</OnHeroContext.Provider>
      </View>
    );
  }
  return (
    <View
      style={[
        { backgroundColor: c.surface, borderRadius: cardRadius(), padding: 22 },
        cardChrome(c, scheme),
        style,
      ]}
    >
      {children}
    </View>
  );
}
