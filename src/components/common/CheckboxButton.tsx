import React, { useEffect, useRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View, ViewStyle } from 'react-native';
import { Check } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface CheckboxButtonProps {
  checked: boolean;
  onToggle: () => void;
  size?: number;
  accessibilityLabel?: string;
}

export const CheckboxButton: React.FC<CheckboxButtonProps> = ({
  checked,
  onToggle,
  size = 22,
  accessibilityLabel,
}) => {
  const { colors, radii, moduleAccents, prefersReducedMotion } = useTheme();
  const scaleAnim = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const checkAnim = useRef(HAS_ANIMATED ? new Animated.Value(checked ? 1 : 0) : null);
  const prevCheckedRef = useRef(checked);

  useEffect(() => {
    if (prevCheckedRef.current === checked) return;
    prevCheckedRef.current = checked;

    if (!HAS_ANIMATED || !scaleAnim.current || !checkAnim.current || prefersReducedMotion) {
      scaleAnim.current?.setValue(1);
      checkAnim.current?.setValue(checked ? 1 : 0);
      return;
    }

    Animated.sequence([
      Animated.spring(scaleAnim.current, {
        toValue: checked ? 1.18 : 0.9,
        stiffness: 440,
        damping: 16,
        mass: 0.7,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(scaleAnim.current, {
        toValue: 1,
        stiffness: 320,
        damping: 20,
        mass: 0.75,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();

    Animated.spring(checkAnim.current, {
      toValue: checked ? 1 : 0,
      stiffness: 380,
      damping: 20,
      mass: 0.7,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [checked, prefersReducedMotion]);

  const webStyle: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          cursor: 'pointer',
          transitionProperty: 'background-color, border-color, transform',
          transitionDuration: '140ms',
          transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
        } as ViewStyle)
      : undefined;

  const boxVisual: ViewStyle = {
    width: size,
    height: size,
    borderRadius: radii.xs,
    backgroundColor: checked ? moduleAccents.tasks.primary : colors.surfaceSecondary,
    borderColor: checked ? moduleAccents.tasks.primary : colors.borderSubtle,
  };

  return (
    <Pressable
      onPress={onToggle}
      hitSlop={12}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={
        accessibilityLabel || (checked ? 'Task completed' : 'Mark task as complete')
      }
      style={({ pressed }) => [
        webStyle,
        pressed && styles.pressed,
      ]}
    >
      {HAS_ANIMATED && scaleAnim.current && checkAnim.current && !prefersReducedMotion ? (
        <Animated.View
          style={[
            styles.box,
            boxVisual,
            { transform: [{ scale: scaleAnim.current }] },
          ]}
        >
          {checked ? (
            <Animated.View
              style={{
                opacity: checkAnim.current,
                transform: [{ scale: checkAnim.current }],
              }}
            >
              <Check
                size={size - 8}
                color={moduleAccents.tasks.onPrimary}
                strokeWidth={2.8}
              />
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : (
        <View style={[styles.box, boxVisual]}>
          {checked ? (
            <Check
              size={size - 8}
              color={moduleAccents.tasks.onPrimary}
              strokeWidth={2.8}
            />
          ) : null}
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  box: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  pressed: {
    transform: [{ scale: 0.9 }],
  },
});
