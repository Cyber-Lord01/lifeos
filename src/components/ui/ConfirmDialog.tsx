import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}

/**
 * Clean Apple Studio Minimal confirmation dialog matching Light/Dark theme tokens.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
  testID = 'confirm-dialog',
}) => {
  const { colors, fonts, radii } = useTheme();

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop} testID={testID}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surfacePrimary,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <Text
            style={[
              styles.title,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {title}
          </Text>
          <Text
            style={[
              styles.message,
              { fontFamily: fonts.regular, color: colors.textSecondary },
            ]}
          >
            {message}
          </Text>
          <View style={styles.actions}>
            <Pressable
              testID={`${testID}-cancel`}
              onPress={onCancel}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.btn,
                {
                  borderRadius: radii.pill,
                  backgroundColor: colors.surfaceSecondary,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.btnText,
                  { fontFamily: fonts.semiBold, color: colors.textPrimary },
                ]}
              >
                {cancelLabel}
              </Text>
            </Pressable>
            <Pressable
              testID={`${testID}-confirm`}
              onPress={onConfirm}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.btn,
                {
                  borderRadius: radii.pill,
                  backgroundColor: destructive ? colors.danger : colors.accentBlue,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.btnText,
                  { fontFamily: fonts.semiBold, color: '#FFFFFF' },
                ]}
              >
                {confirmLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 14, 22, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    gap: 10,
  },
  title: {
    fontSize: 17,
    lineHeight: 22,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  btn: {
    flex: 1,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    fontSize: 14,
  },
});
