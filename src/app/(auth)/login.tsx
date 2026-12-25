import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react-native';
import { useLifeOS } from '../../context/LifeOSContext';
import { useTheme } from '../../context/ThemeContext';
import { ApiError } from '../../services/apiClient';
import { applyWebThemeAttribute } from '../../utils/webInputStyles';

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { login, isLoading: isGlobalLoading } = useLifeOS();
  const { mode, colors, fonts, radii, space, layout, shadows, isDesktop } = useTheme();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [focusedInput, setFocusedInput] = useState<'email' | 'password' | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') {
      applyWebThemeAttribute(mode);
      return () => applyWebThemeAttribute(null);
    }
    return undefined;
  }, [mode]);

  const validate = useCallback((): boolean => {
    let isValid = true;
    setEmailError(null);
    setPasswordError(null);
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setEmailError('Please enter your email address');
      isValid = false;
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEmailError('Please enter a valid email address');
      isValid = false;
    }

    if (!password) {
      setPasswordError('Please enter your password');
      isValid = false;
    }

    return isValid;
  }, [email, password]);

  const handleSubmit = async () => {
    if (isSubmitting || isGlobalLoading) return;

    if (!validate()) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await login({
        email: email.trim(),
        password,
      });
      // Successful login automatically redirects to /(tabs) via RootNavigationGuard
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setErrorMessage('Invalid email or password. Please verify your credentials.');
        } else if (err.isNetworkError) {
          setErrorMessage('Network error: Unable to reach the server. Please check your connection.');
        } else if (err.isTimeout) {
          setErrorMessage('Connection timed out. Please try again.');
        } else {
          setErrorMessage(err.message || 'Login failed. Please try again.');
        }
      } else if (err instanceof Error) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('An unexpected error occurred. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = () => {
    Alert.alert(
      'Password Recovery',
      'Password recovery is not available yet. Please contact support for assistance.',
      [{ text: 'OK' }]
    );
  };

  const isBusy = isSubmitting || isGlobalLoading;

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.backgroundPrimary,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      {/* Background Ambient Radial Glow Accents */}
      <View
        style={[styles.ambientGlowTop, { backgroundColor: colors.cyanTint }]}
        pointerEvents="none"
      />
      <View
        style={[styles.ambientGlowBottom, { backgroundColor: colors.violetTint }]}
        pointerEvents="none"
      />

      <KeyboardAvoidingView
        style={styles.keyboardAvoid}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { maxWidth: isDesktop ? layout.desktop.maxFormWidth : 440 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top Brand Identity & Ambient Glow */}
          <View style={styles.brandContainer}>
            <View style={styles.nodeWrapper}>
              <View style={[styles.diffuseGlowOuter, { backgroundColor: colors.cyanTint }]} />
              <View style={[styles.diffuseGlowInner, { backgroundColor: colors.violetTint }]} />
              <View
                style={[
                  shadows.intelligenceGlow,
                  styles.nodeCircle,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderColor: colors.borderActive,
                  },
                ]}
              >
                <Svg width={32} height={32} viewBox="0 0 32 32" fill="none">
                  <Path
                    d="M8 16C8 12.6863 10.6863 10 14 10C16.2091 10 18.1408 11.196 19.1623 12.9818C19.7891 14.078 20.8434 16 22 16C24.2091 16 26 17.7909 26 20C26 22.2091 24.2091 24 22 24C19.7909 24 17.8592 22.804 16.8377 21.0182C16.2109 19.922 15.1566 18 14 18C11.7909 18 10 16.2091 10 14"
                    stroke={colors.accentCyan}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <Circle cx={14} cy={10} r={1.5} fill={colors.accentCyan} />
                  <Circle cx={22} cy={24} r={1.5} fill={colors.accentCyan} />
                  <Circle cx={16} cy={16} r={2} fill={colors.accentViolet} />
                </Svg>
              </View>
            </View>

            {/* LifeOS Core Status Badge */}
            <View
              style={[
                styles.statusBadge,
                {
                  borderRadius: radii.pill,
                  backgroundColor: colors.cyanTint,
                  borderColor: colors.borderActive,
                },
              ]}
            >
              <View style={[styles.statusBadgeDot, { backgroundColor: colors.accentCyan }]} />
              <Text
                style={[
                  styles.statusBadgeText,
                  { fontFamily: fonts.semiBold, color: colors.accentCyan },
                ]}
              >
                LifeOS Core 4.2
              </Text>
            </View>

            {/* Headline and Narrative */}
            <Text style={[styles.headline, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
              Welcome Back.
            </Text>
            <Text style={[styles.subhead, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
              Your personal space is ready. Sign in and continue where you left off.
            </Text>
          </View>

          {/* Login Module Card */}
          <View
            testID="login-form-card"
            style={[
              shadows.elevated,
              styles.loginCard,
              {
                backgroundColor: colors.surfacePrimary,
                borderRadius: radii.dialog,
                borderColor: colors.borderSubtle,
                padding: isDesktop ? space.space6 + 4 : space.space5,
              },
            ]}
          >
            {/* Form Fields */}
            <View style={styles.formGroup}>
              {/* Email Address Field */}
              <View style={styles.fieldWrapper}>
                <View style={styles.fieldHeaderRow}>
                  <Text style={[styles.fieldLabel, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
                    Email Address
                  </Text>
                  {emailError && (
                    <Text style={[styles.inlineErrorText, { fontFamily: fonts.regular, color: colors.danger }]}>
                      {emailError}
                    </Text>
                  )}
                </View>

                <View
                  testID="lifeos-input-group"
                  style={[
                    styles.inputContainer,
                    {
                      borderRadius: radii.control,
                      borderColor: colors.borderSubtle,
                      backgroundColor: colors.surfaceSecondary,
                    },
                    focusedInput === 'email' && {
                      borderColor: colors.accentCyan,
                      shadowColor: colors.accentCyan,
                      shadowOffset: { width: 0, height: 0 },
                      shadowOpacity: 0.18,
                      shadowRadius: 6,
                      elevation: 1,
                    },
                    Boolean(emailError) && { borderColor: colors.danger },
                  ]}
                >
                  <Mail
                    size={19}
                    color={focusedInput === 'email' ? colors.accentCyan : colors.textMuted}
                    style={styles.leadingIcon}
                  />
                  <TextInput
                    style={[
                      styles.textInput,
                      { fontFamily: fonts.regular, color: colors.textPrimary },
                    ]}
                    placeholder="Enter your email address"
                    placeholderTextColor={colors.textMuted}
                    value={email}
                    onChangeText={(val) => {
                      setEmail(val);
                      if (emailError) setEmailError(null);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    autoComplete="email"
                    editable={!isBusy}
                    onFocus={() => setFocusedInput('email')}
                    onBlur={() => setFocusedInput(null)}
                  />
                </View>
              </View>

              {/* Password Field */}
              <View style={styles.fieldWrapper}>
                <View style={styles.fieldHeaderRow}>
                  <Text style={[styles.fieldLabel, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
                    Password
                  </Text>
                  {passwordError && (
                    <Text style={[styles.inlineErrorText, { fontFamily: fonts.regular, color: colors.danger }]}>
                      {passwordError}
                    </Text>
                  )}
                </View>

                <View
                  testID="lifeos-input-group"
                  style={[
                    styles.inputContainer,
                    {
                      borderRadius: radii.control,
                      borderColor: colors.borderSubtle,
                      backgroundColor: colors.surfaceSecondary,
                    },
                    focusedInput === 'password' && {
                      borderColor: colors.accentCyan,
                      shadowColor: colors.accentCyan,
                      shadowOffset: { width: 0, height: 0 },
                      shadowOpacity: 0.18,
                      shadowRadius: 6,
                      elevation: 1,
                    },
                    Boolean(passwordError) && { borderColor: colors.danger },
                  ]}
                >
                  <Lock
                    size={19}
                    color={focusedInput === 'password' ? colors.accentCyan : colors.textMuted}
                    style={styles.leadingIcon}
                  />
                  <TextInput
                    style={[
                      styles.textInput,
                      { fontFamily: fonts.regular, color: colors.textPrimary },
                    ]}
                    placeholder="Enter your password"
                    placeholderTextColor={colors.textMuted}
                    value={password}
                    onChangeText={(val) => {
                      setPassword(val);
                      if (passwordError) setPasswordError(null);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="current-password"
                    editable={!isBusy}
                    onFocus={() => setFocusedInput('password')}
                    onBlur={() => setFocusedInput(null)}
                  />
                  <Pressable
                    onPress={() => setShowPassword((prev) => !prev)}
                    style={styles.eyeButton}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <EyeOff size={19} color={colors.textSecondary} />
                    ) : (
                      <Eye size={19} color={colors.textSecondary} />
                    )}
                  </Pressable>
                </View>

                {/* Forgot Password Subtle Link */}
                <View style={styles.forgotPasswordRow}>
                  <Pressable
                    onPress={handleForgotPassword}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Forgot password"
                  >
                    <Text
                      style={[
                        styles.forgotPasswordText,
                        { fontFamily: fonts.medium, color: colors.accentCyan },
                      ]}
                    >
                      Forgot Password?
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* Error Notice Banner */}
              {errorMessage && (
                <View
                  style={[
                    styles.errorNoticeBanner,
                    {
                      borderRadius: radii.control,
                      backgroundColor: colors.dangerTint,
                      borderColor: colors.danger,
                    },
                  ]}
                >
                  <AlertCircle size={16} color={colors.danger} />
                  <Text
                    style={[
                      styles.errorNoticeText,
                      { fontFamily: fonts.regular, color: colors.danger },
                    ]}
                  >
                    {errorMessage}
                  </Text>
                </View>
              )}

              {/* Primary Action Button */}
              <Pressable
                onPress={handleSubmit}
                disabled={isBusy}
                style={({ pressed }) => [
                  shadows.intelligenceGlow,
                  styles.submitButton,
                  {
                    borderRadius: radii.lg,
                    backgroundColor: colors.accentCyan,
                  },
                  isBusy && styles.submitButtonDisabled,
                  pressed && !isBusy && styles.buttonPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Sign in"
              >
                {isBusy ? (
                  <View style={styles.buttonContentRow}>
                    <ActivityIndicator size="small" color={colors.onAccentCyan} />
                    <Text
                      style={[
                        styles.submitButtonText,
                        { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                      ]}
                    >
                      Authenticating...
                    </Text>
                  </View>
                ) : (
                  <View style={styles.buttonContentRow}>
                    <Text
                      style={[
                        styles.submitButtonText,
                        { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                      ]}
                    >
                      Sign In
                    </Text>
                    <ArrowRight size={18} color={colors.onAccentCyan} strokeWidth={2.4} />
                  </View>
                )}
              </Pressable>
            </View>
          </View>

          {/* Bottom Routing & Security Trust Badge */}
          <View style={styles.bottomRoutingContainer}>
            {/* Create Account Link */}
            <View style={styles.createAccountRow}>
              <Text style={[styles.noAccountText, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                Don&apos;t have an account?
              </Text>
              <Pressable
                onPress={() => {
                  if (!isBusy) {
                    router.push('/(auth)/register');
                  }
                }}
                disabled={isBusy}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Create account"
              >
                <Text style={[styles.createAccountLink, { fontFamily: fonts.bold, color: colors.accentCyan }]}>
                  Create Account
                </Text>
              </Pressable>
            </View>

            {/* Security Trust Badge */}
            <View
              style={[
                styles.trustBadgePill,
                {
                  borderRadius: radii.pill,
                  backgroundColor: colors.cyanTint,
                  borderColor: colors.borderActive,
                },
              ]}
            >
              <ShieldCheck size={15} color={colors.accentCyan} strokeWidth={2.4} />
              <Text style={[styles.trustBadgeText, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                Secure Token Storage
              </Text>
              <View style={[styles.trustDot, { backgroundColor: colors.textMuted }]} />
              <Text style={[styles.trustBadgeText, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                Protected Vault
              </Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
  },
  ambientGlowTop: {
    position: 'absolute',
    top: -80,
    left: '20%',
    width: 280,
    height: 280,
    borderRadius: 140,
    opacity: 0.7,
  },
  ambientGlowBottom: {
    position: 'absolute',
    bottom: -60,
    right: -40,
    width: 240,
    height: 240,
    borderRadius: 120,
    opacity: 0.65,
  },
  keyboardAvoid: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 28,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    width: '100%',
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 20,
  },
  nodeWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    width: 80,
    height: 80,
  },
  diffuseGlowOuter: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  diffuseGlowInner: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  nodeCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderWidth: 1,
    marginBottom: 12,
  },
  statusBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusBadgeText: {
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  headline: {
    fontSize: 26,
    lineHeight: 33,
    letterSpacing: -0.4,
    marginBottom: 6,
    textAlign: 'center',
  },
  subhead: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    maxWidth: 300,
  },
  loginCard: {
    width: '100%',
    borderWidth: 1,
  },
  formGroup: {
    gap: 16,
  },
  fieldWrapper: {
    gap: 6,
  },
  fieldHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
  },
  inlineErrorText: {
    fontSize: 12,
    textAlign: 'right',
    flexShrink: 1,
  },
  inputContainer: {
    height: 48,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  leadingIcon: {
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    paddingVertical: 0,
    fontSize: 14,
  },
  eyeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  forgotPasswordRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingTop: 2,
  },
  forgotPasswordText: {
    fontSize: 12,
  },
  errorNoticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderWidth: 1,
  },
  errorNoticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  submitButton: {
    position: 'relative',
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginTop: 4,
  },
  submitButtonDisabled: {
    opacity: 0.7,
  },
  buttonContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  submitButtonText: {
    fontSize: 15,
  },
  buttonPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.99 }],
  },
  bottomRoutingContainer: {
    alignItems: 'center',
    marginTop: 24,
    gap: 16,
  },
  createAccountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  noAccountText: {
    fontSize: 14,
  },
  createAccountLink: {
    fontSize: 14,
  },
  trustBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
  },
  trustBadgeText: {
    fontSize: 11,
  },
  trustDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
});
