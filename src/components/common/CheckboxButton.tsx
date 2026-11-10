import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Colors, BorderRadius } from '../../constants/theme';
import { Check } from 'lucide-react-native';

interface CheckboxButtonProps {
  checked: boolean;
  onToggle: () => void;
  size?: number;
}

export const CheckboxButton: React.FC<CheckboxButtonProps> = ({
  checked,
  onToggle,
  size = 22,
}) => {
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={8}
      style={({ pressed }) => [
        styles.box,
        {
          width: size,
          height: size,
          backgroundColor: checked ? Colors.success : '#FFFFFF',
          borderColor: checked ? Colors.success : Colors.outlineVariant,
        },
        pressed && styles.pressed,
      ]}
    >
      {checked && <Check size={size - 8} color="#FFFFFF" strokeWidth={3} />}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  box: {
    borderRadius: BorderRadius.sm,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    transform: [{ scale: 0.92 }],
  },
});
