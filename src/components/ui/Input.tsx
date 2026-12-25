import React, { useState } from 'react';
import {
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';

export interface InputProps extends Omit<TextInputProps, 'style'> {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  numericTabular?: boolean;
  leftAdornment?: React.ReactNode;
  rightAdornment?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  testID?: string;
  groupTestID?: string;
}

/**
 * Accessible form input with an explicit visible label, distinct focused border,
 * validation error state, disabled treatment, and optional tabular numeral alignment.
 */
export function Input({
  label,
  required = false,
  hint,
  error,
  disabled = false,
  editable = true,
  numericTabular = false,
  leftAdornment,
  rightAdornment,
  containerStyle,
  inputStyle,
  testID,
  groupTestID = 'lifeos-input-group',
  onFocus,
  onBlur,
  ...rest
}: InputProps) {
  const { colors, typography, radii, borders, fonts, space } = useTheme();
  const [focused, setFocused] = useState(false);
  const isDisabled = disabled || editable === false;

  const borderColor = error
    ? colors.danger
    : focused
      ? colors.borderActive
      : colors.borderSubtle;

  return (
    <View style={[styles.wrapper, containerStyle]}>
      <View style={styles.labelRow}>
        <Text style={[typography.label, { color: error ? colors.danger : colors.textSecondary }]}>
          {label}
          {required ? <Text style={{ color: colors.accentCyan }}> *</Text> : null}
        </Text>
      </View>

      <View
        testID={groupTestID}
        style={[
          styles.fieldShell,
          {
            backgroundColor: isDisabled ? colors.surfaceTertiary : colors.surfaceSecondary,
            borderColor,
            borderWidth: focused ? borders.focus : borders.thin,
            borderRadius: radii.md,
            paddingHorizontal: space.space3,
            opacity: isDisabled ? 0.65 : 1,
          },
        ]}
      >
        {leftAdornment ? <View style={styles.adornment}>{leftAdornment}</View> : null}
        <TextInput
          testID={testID}
          editable={!isDisabled}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accentCyan}
          accessibilityLabel={rest.accessibilityLabel ?? label}
          accessibilityState={{ disabled: isDisabled }}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            {
              color: isDisabled ? colors.textSecondary : colors.textPrimary,
              fontFamily: fonts.regular,
            },
            numericTabular && typography.tabular,
            inputStyle,
          ]}
          {...rest}
        />
        {rightAdornment ? <View style={styles.adornment}>{rightAdornment}</View> : null}
      </View>

      {error ? (
        <Text style={[typography.bodySmall, styles.helperText, { color: colors.danger }]}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={[typography.bodySmall, styles.helperText, { color: colors.textMuted }]}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  labelRow: {
    marginBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
  },
  fieldShell: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  adornment: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minHeight: 42,
    fontSize: 14,
    paddingVertical: 10,
  },
  helperText: {
    marginTop: 6,
  },
});
