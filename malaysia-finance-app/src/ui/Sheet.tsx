import { useEffect, useRef, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t } from '@/i18n/t';
import { AppText } from './AppText';
import { useTheme } from './useTheme';
import { motionTiming } from './motion';
import { useMotion } from './useMotion';

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode | ((dismiss: () => void) => ReactNode);
  /** Save/Cancel buttons: pinned under the scrolling content so they never scroll away. */
  footer?: ReactNode;
  /** A full-screen page instead of a bottom sheet, with the title centred between a back arrow and a close cross. */
  tall?: boolean;
  /** Uses a larger, left-aligned heading in a tall sheet. */
  leadingTitle?: boolean;
  /** Shows a back arrow on the left of a `tall` sheet. */
  onBack?: () => void;
  /** Leading action in a bottom sheet with a centered title. */
  headerAction?: ReactNode;
};

const DISMISS_DISTANCE = 120;

/** Bottom sheet: slides up, closes by dragging down, the backdrop or the close button. */
export function Sheet({ visible, title, onClose, children, footer, tall = false, leadingTitle = false, onBack, headerAction }: Props) {
  const { c } = useTheme();
  const { height } = useWindowDimensions();
  const reduced = useMotion();
  const offset = useSharedValue(1);
  const sheetHeight = useSharedValue(height);
  const backdrop = useSharedValue(0);
  const dismissing = useSharedValue(false);
  const epoch = useRef({ value: 0 });
  const latestClose = useRef(onClose);
  useEffect(() => { latestClose.current = onClose; }, [onClose]);

  const settle = motionTiming('change', reduced);

  useEffect(() => {
    const lifetime = epoch.current;
    lifetime.value++;
    return () => { lifetime.value++; };
  }, [visible]);

  const finishDismiss = (started: number) => {
    if (epoch.current.value !== started || !visible || !dismissing.value) return;
    dismissing.value = false;
    latestClose.current();
  };

  useEffect(() => {
    if (visible) {
      if (dismissing.value) {
        if (reduced) {
          dismissing.value = false;
          latestClose.current();
        }
        return;
      }
      offset.value = withTiming(0, motionTiming('sheet', reduced));
      backdrop.value = withTiming(1, motionTiming('sheet', reduced));
    } else {
      dismissing.value = false;
      offset.value = 1;
      backdrop.value = 0;
    }
  }, [visible, reduced, offset, backdrop, dismissing]);

  const requestClose = () => {
    if (dismissing.value) return;
    if (reduced || tall) { latestClose.current(); return; }
    dismissing.value = true;
    const started = epoch.current.value;
    backdrop.value = withTiming(0, motionTiming('dismiss', false));
    offset.value = withTiming(1, motionTiming('dismiss', false), finished => {
      if (finished) runOnJS(finishDismiss)(started);
    });
  };

  const drag = Gesture.Pan()
    .onUpdate((e) => {
      if (dismissing.value) return;
      offset.value = Math.min(1, Math.max(0, e.translationY / Math.max(1, sheetHeight.value)));
    })
    .onEnd((e) => {
      if (dismissing.value) return;
      if (e.translationY > DISMISS_DISTANCE) runOnJS(requestClose)();
      else offset.value = withTiming(0, settle);
    });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value * sheetHeight.value }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value * 0.4 }));

  if (!visible) return null;
  const content = typeof children === 'function' ? children(requestClose) : children;
  if (tall) {
    return (
      <Modal animationType={reduced ? 'none' : 'slide'} visible onRequestClose={requestClose} statusBarTranslucent>
        <SafeAreaView style={{ flex: 1, backgroundColor: c.ground }}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14 }}>
              {leadingTitle && !onBack ? null : (
                <View style={{ width: 32 }}>
                  {onBack ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('addflow.back')} onPress={onBack} hitSlop={12}>
                      <Ionicons name="chevron-back" size={24} color={c.text} />
                    </Pressable>
                  ) : null}
                </View>
              )}
              <AppText variant={leadingTitle ? 'title' : 'bodyStrong'}
                style={{ flexShrink: 1, textAlign: leadingTitle ? 'left' : 'center' }}>{title}</AppText>
              <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={onClose} hitSlop={12} style={{ width: 32, alignItems: 'flex-end' }}>
                <Ionicons name="close" size={24} color={c.text} />
              </Pressable>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 4 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {content}
            </ScrollView>
            {footer ? <View testID="sheet-footer" style={{ padding: 16 }}>{footer}</View> : null}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }
  return (
    <Modal transparent animationType="none" visible onRequestClose={requestClose} statusBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000' }, backdropStyle]}>
          <Pressable accessibilityLabel={t('common.dismiss')} style={{ flex: 1 }} onPress={requestClose} />
        </Animated.View>
        <KeyboardAvoidingView
          testID="sheet-keyboard-avoider"
          behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
          style={{ flex: 1, justifyContent: 'flex-end' }}
          pointerEvents="box-none"
        >
        <Animated.View
          onLayout={(event) => { sheetHeight.value = event.nativeEvent.layout.height; }}
          style={[
            { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 32, gap: 16 },
            sheetStyle,
          ]}
        >
          {/* Only the handle and title row drag the sheet closed, so scrolling the content below never closes it. */}
          <GestureDetector gesture={drag}>
            <View style={{ gap: 16 }}>
              <View style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: c.control }} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                {headerAction ? <View style={{ width: 56, alignItems: 'flex-start' }}>{headerAction}</View> : null}
                <AppText variant="section" style={headerAction ? { flex: 1, textAlign: 'center', marginHorizontal: 8 } : undefined}>{title}</AppText>
                <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={requestClose} hitSlop={12}
                  style={headerAction ? { width: 56, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' } : undefined}>
                  {headerAction ? (
                    <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="close" size={22} color={c.accentInk} />
                    </View>
                  ) : <AppText variant="bodyStrong" tone="muted">{t('common.close')}</AppText>}
                </Pressable>
              </View>
            </View>
          </GestureDetector>
          {/* Long forms scroll inside the sheet instead of running off the screen. */}
          <ScrollView style={{ maxHeight: height * 0.7 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {content}
          </ScrollView>
          {footer ? <View testID="sheet-footer">{footer}</View> : null}
        </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}
