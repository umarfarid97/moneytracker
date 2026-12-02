import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';
import { CATEGORY_ICONS, type IconName } from './theme';

const colours = ['#B64C10', '#08756C', '#2460AE', '#7544AC', '#AC3269', '#366B38'];

export function RecurringIconBadge({ icon, size = 42 }: { icon: IconName; size?: number }) {
  const index = Math.max(0, CATEGORY_ICONS.indexOf(icon));
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size, height: size, borderRadius: size / 2,
        backgroundColor: colours[index % colours.length],
        alignItems: 'center', justifyContent: 'center',
      }}
    >
      <Ionicons name={icon} size={Math.round(size * 0.55)} color="#FFFFFF" />
    </View>
  );
}
