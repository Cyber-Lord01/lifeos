import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Colors, BorderRadius } from '../../constants/theme';
import { Check } from 'lucide-react-native';

interface CheckboxButtonProps {
  checked: boolean;
  onToggle: () => void;
  size?: number;
  accessibilityLabel?: string;
}

export const CheckboxButton: React.FC<CheckboxButtonProps> = ({
  checked,
  onToggle,
  size = 20,
  accessibilityLabel,
}) => {
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={12}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={accessibilityLabel || (checked ? 'Task completed' : 'Mark task as complete')}
      style={({ pressed }) => [
        styles.box,
        {
          width: size,
          height: size,
          backgroundColor: checked ? Colors.primaryContainer : Colors.surfaceContainerHigh,
          borderColor: checked ? Colors.primaryContainer : 'rgba(193, 200, 196, 0.5)',
        },
        pressed && styles.pressed,
      ]}
    >
      {checked && (
        <Check
          size={size - 7}
          color={Colors.onPrimaryContainer}
          strokeWidth={2.8}
        />
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  box: {
    borderRadius: BorderRadius.sm, // 6px (rounded-md)
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  pressed: {
    transform: [{ scale: 0.9 }],
  },
});
