import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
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
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
} from 'lucide-react-native';
import { useLifeOS } from '../../context/LifeOSContext';
import { useTheme } from '../../context/ThemeContext';
import { AuthLivingEmblem } from '../../components/common/AuthLivingEmblem';
import { ApiError } from '../../services/apiClient';
import { applyWebThemeAttribute } from '../../utils/webInputStyles';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.sequence === 'function' &&
    typeof Animated.timing === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export default function RegisterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { register, isLoading: isGlobalLoading } = useLifeOS();
  const { mode, colors, fonts, radii, space, layout, shadows, isDesktop, prefersReducedMotion } =
    useTheme();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [fullNameError, setFullNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmPasswordError, setConfirmPasswordError] = useState<string | null>(null);
  const [termsError, setTermsError] = useState<string | null>(null);
  const [focusedInput, setFocusedInput] = useState<
    'fullName' | 'email' | 'password' | 'confirmPassword' | null
  >(null);

  const shakeX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const errorBannerAnim = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  const triggerErrorShake = useCallback(() => {
    if (!HAS_ANIMATED || prefersReducedMotion || !shakeX.current) return;
    shakeX.current.setValue(0);
    Animated.sequence([
      Animated.timing(shakeX.current, { toValue: 11, duration: 52, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeX.current, { toValue: -10, duration: 54, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeX.current, { toValue: 8, duration: 54, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeX.current, { toValue: -6, duration: 52, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeX.current, { toValue: 3, duration: 48, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeX.current, { toValue: 0, duration: 46, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (!errorMessage || !HAS_ANIMATED || prefersReducedMotion || !errorBannerAnim.current) {
      return;
    }
    errorBannerAnim.current.setValue(0);
    Animated.spring(errorBannerAnim.current, {
      toValue: 1,
      stiffness: 280,
      damping: 20,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [errorMessage, prefersReducedMotion]);

  useEffect(() => {
    if (Platform.OS === 'web') {
      applyWebThemeAttribute(mode);
      return () => applyWebThemeAttribute(null);
    }
    return undefined;
  }, [mode]);

  const isPasswordMinLength = password.length >= 8;
  const isConfirmMismatched = confirmPassword.length > 0 && password !== confirmPassword;

  const validate = useCallback((): boolean => {
    let isValid = true;
    setFullNameError(null);
    setEmailError(null);
    setPasswordError(null);
    setConfirmPasswordError(null);
    setTermsError(null);
    setErrorMessage(null);

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setFullNameError('Please enter your full name');
      isValid = false;
    } else if (trimmedName.length > 120) {
      setFullNameError('Full name must be 120 characters or less');
      isValid = false;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setEmailError('Please enter your email address');
      isValid = false;
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEmailError('Please enter a valid email address');
      isValid = false;
    }

    if (!password) {
      setPasswordError('Please enter a password');
      isValid = false;
    } else if (password.length < 8) {
      setPasswordError('Password must be at least 8 characters long');
      isValid = false;
    }

    if (!confirmPassword) {
      setConfirmPasswordError('Please confirm your password');
      isValid = false;
    } else if (password !== confirmPassword) {
      setConfirmPasswordError('Passwords do not match');
      isValid = false;
    }

    if (!agreeTerms) {
      setTermsError('Please agree to the Terms of Service to create an account');
      isValid = false;
    }

    return isValid;
  }, [fullName, email, password, confirmPassword, agreeTerms]);

  const handleSubmit = async () => {
    if (isSubmitting || isGlobalLoading) return;

    if (!validate()) {
      triggerErrorShake();
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await register({
        full_name: fullName.trim(),
        email: email.trim(),
        password,
      });
      // Auth success: navigation guard automatically redirects to (tabs)
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 400 && err.message.toLowerCase().includes('already registered')) {
          setErrorMessage('An account with this email address already exists. Please sign in instead.');
        } else if (err.status === 422) {
          setErrorMessage('Validation error: Please review the form fields and try again.');
        } else if (err.isNetworkError) {
          setErrorMessage('Network error: Unable to reach the server. Please check your connection.');
        } else if (err.isTimeout) {
          setErrorMessage('Connection timed out. Please try again.');
        } else {
          setErrorMessage(err.message || 'Registration failed. Please try again.');
        }
      } else if (err instanceof Error) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('An unexpected error occurred. Please try again.');
      }
      triggerErrorShake();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTermsInfo = () => {
    Alert.alert(
      'Terms & Privacy Notice',
      'Official Terms of Service and Privacy Policy documentation are currently in preparation for publication. By registering during this preview, you acknowledge that LifeOS is provided as-is for evaluation purposes.',
      [{ text: 'Understood' }]
    );
  };

  const isBusy = isSubmitting || isGlobalLoading;
  const maxFormWidth = isDesktop ? layout.desktop.maxFormWidth : 440;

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
      {/* Top Header Bar */}
      <View
        style={[
          styles.topHeaderBar,
          {
            backgroundColor: colors.surfaceFloating,
            borderBottomColor: colors.borderSubtle,
          },
        ]}
      >
        <View
          style={[
            styles.topHeaderInner,
            isDesktop ? { maxWidth: layout.desktop.maxFormWidth } : undefined,
          ]}
        >
          <Pressable
            onPress={() => router.back()}
            disabled={isBusy}
            style={styles.backButton}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={20} color={colors.textSecondary} strokeWidth={2.2} />
          </Pressable>

          <Text style={[styles.topHeaderTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            Create Account
          </Text>

          <View style={[styles.avatarPlaceholder, { backgroundColor: colors.surfaceSecondary, borderColor: colors.borderSubtle }]}>
            <User size={16} color={colors.textSecondary} />
          </View>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.keyboardAvoid}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { maxWidth: maxFormWidth },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Living Brand Header */}
          <View style={styles.brandContainer}>
            <AuthLivingEmblem />

            <Text style={[styles.headline, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
              Create Your Account.
            </Text>
            <Text style={[styles.subhead, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
              Start building a calm, intentional LifeOS workspace.
            </Text>
          </View>

          {/* Registration Module Card */}
          <Animated.View
            testID="register-form-card"
            style={[
              shadows.floating,
              styles.registerCard,
              {
                backgroundColor: colors.surfacePrimary,
                borderRadius: 26,
                borderColor: errorMessage ? colors.danger : colors.borderSubtle,
                padding: isDesktop ? space.space6 + 4 : space.space6,
              },
              HAS_ANIMATED && shakeX.current && !prefersReducedMotion
                ? { transform: [{ translateX: shakeX.current }] }
                : undefined,
            ]}
          >
            <View style={styles.formGroup}>
              {/* Full Name Field */}
              <View style={styles.fieldWrapper}>
                <View style={styles.fieldHeaderRow}>
                  <Text style={[styles.fieldLabel, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
                    Full Name
                  </Text>
                  {fullNameError && (
                    <Text style={[styles.inlineErrorText, { fontFamily: fonts.regular, color: colors.danger }]}>
                      {fullNameError}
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
                    focusedInput === 'fullName' && {
                      borderColor: colors.accentCyan,
                      shadowColor: colors.accentCyan,
                      shadowOffset: { width: 0, height: 0 },
                      shadowOpacity: 0.18,
                      shadowRadius: 6,
                      elevation: 1,
                    },
                    Boolean(fullNameError) && { borderColor: colors.danger },
                  ]}
                >
                  <User
                    size={19}
                    color={focusedInput === 'fullName' ? colors.accentCyan : colors.textMuted}
                    style={styles.leadingIcon}
                  />
                  <TextInput
                    style={[styles.textInput, { fontFamily: fonts.regular, color: colors.textPrimary }]}
                    placeholder="Enter your full name"
                    placeholderTextColor={colors.textMuted}
                    value={fullName}
                    onChangeText={(val) => {
                      setFullName(val);
                      if (fullNameError) setFullNameError(null);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    autoCapitalize="words"
                    autoCorrect={false}
                    autoComplete="name"
                    editable={!isBusy}
                    onFocus={() => setFocusedInput('fullName')}
                    onBlur={() => setFocusedInput(null)}
                  />
                </View>
              </View>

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
                    style={[styles.textInput, { fontFamily: fonts.regular, color: colors.textPrimary }]}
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
                    style={[styles.textInput, { fontFamily: fonts.regular, color: colors.textPrimary }]}
                    placeholder="Create a password"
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
                    autoComplete="new-password"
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

                {/* Live 8-Character Password Requirement Indicator */}
                <View style={styles.ruleRow}>
                  <View
                    style={[
                      styles.ruleDotCircle,
                      isPasswordMinLength
                        ? { backgroundColor: colors.success, borderColor: colors.success }
                        : {
                            backgroundColor: colors.surfaceSecondary,
                            borderColor: colors.borderSubtle,
                          },
                    ]}
                  >
                    {isPasswordMinLength && (
                      <Check size={11} color={colors.onAccentCyan} strokeWidth={3} />
                    )}
                  </View>
                  <Text
                    style={[
                      styles.ruleText,
                      {
                        fontFamily: isPasswordMinLength ? fonts.medium : fonts.regular,
                        color: isPasswordMinLength ? colors.success : colors.textMuted,
                      },
                    ]}
                  >
                    Password must contain at least 8 characters.
                  </Text>
                </View>
              </View>

              {/* Confirm Password Field */}
              <View style={styles.fieldWrapper}>
                <View style={styles.fieldHeaderRow}>
                  <Text style={[styles.fieldLabel, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
                    Confirm Password
                  </Text>
                  {confirmPasswordError && (
                    <Text style={[styles.inlineErrorText, { fontFamily: fonts.regular, color: colors.danger }]}>
                      {confirmPasswordError}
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
                    focusedInput === 'confirmPassword' && {
                      borderColor: colors.accentCyan,
                      shadowColor: colors.accentCyan,
                      shadowOffset: { width: 0, height: 0 },
                      shadowOpacity: 0.18,
                      shadowRadius: 6,
                      elevation: 1,
                    },
                    (Boolean(confirmPasswordError) || isConfirmMismatched) && {
                      borderColor: colors.danger,
                    },
                  ]}
                >
                  <Lock
                    size={19}
                    color={focusedInput === 'confirmPassword' ? colors.accentCyan : colors.textMuted}
                    style={styles.leadingIcon}
                  />
                  <TextInput
                    style={[styles.textInput, { fontFamily: fonts.regular, color: colors.textPrimary }]}
                    placeholder="Confirm your password"
                    placeholderTextColor={colors.textMuted}
                    value={confirmPassword}
                    onChangeText={(val) => {
                      setConfirmPassword(val);
                      if (confirmPasswordError) setConfirmPasswordError(null);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    secureTextEntry={!showConfirmPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="new-password"
                    editable={!isBusy}
                    onFocus={() => setFocusedInput('confirmPassword')}
                    onBlur={() => setFocusedInput(null)}
                  />
                  <Pressable
                    onPress={() => setShowConfirmPassword((prev) => !prev)}
                    style={styles.eyeButton}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={19} color={colors.textSecondary} />
                    ) : (
                      <Eye size={19} color={colors.textSecondary} />
                    )}
                  </Pressable>
                </View>

                {isConfirmMismatched && !confirmPasswordError && (
                  <Text style={[styles.inlineErrorText, { fontFamily: fonts.regular, color: colors.danger, textAlign: 'left' }]}>
                    Passwords do not match.
                  </Text>
                )}
              </View>

              {/* Terms of Service & Privacy Acceptance Checkbox */}
              <View style={styles.termsRow}>
                <Pressable
                  onPress={() => {
                    setAgreeTerms((prev) => !prev);
                    if (termsError) setTermsError(null);
                  }}
                  style={styles.checkboxTouchable}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: agreeTerms }}
                  accessibilityLabel="Agree to Terms of Service and Privacy Policy"
                >
                  <View
                    style={[
                      styles.customCheckbox,
                      agreeTerms
                        ? {
                            backgroundColor: colors.accentCyan,
                            borderColor: colors.accentCyan,
                          }
                        : {
                            backgroundColor: colors.surfaceSecondary,
                            borderColor: termsError ? colors.danger : colors.borderSubtle,
                          },
                    ]}
                  >
                    {agreeTerms && (
                      <Check size={13} color={colors.onAccentCyan} strokeWidth={2.8} />
                    )}
                  </View>
                </Pressable>

                <View style={styles.termsTextCol}>
                  <Text style={[styles.termsText, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                    I agree to the{' '}
                    <Text
                      onPress={handleTermsInfo}
                      style={{ fontFamily: fonts.semiBold, color: colors.accentCyan }}
                    >
                      Terms of Service
                    </Text>{' '}
                    and{' '}
                    <Text
                      onPress={handleTermsInfo}
                      style={{ fontFamily: fonts.semiBold, color: colors.accentCyan }}
                    >
                      Privacy Policy
                    </Text>
                    .
                  </Text>
                  {termsError && (
                    <Text
                      style={[
                        styles.inlineErrorText,
                        { fontFamily: fonts.regular, color: colors.danger, textAlign: 'left' },
                      ]}
                    >
                      {termsError}
                    </Text>
                  )}
                </View>
              </View>

              {/* Error Notice Banner */}
              {errorMessage && (
                <Animated.View
                  style={[
                    styles.errorNoticeBanner,
                    {
                      borderRadius: radii.control,
                      backgroundColor: colors.dangerTint,
                      borderColor: colors.danger,
                    },
                    HAS_ANIMATED && errorBannerAnim.current && !prefersReducedMotion
                      ? {
                          opacity: errorBannerAnim.current,
                          transform: [
                            {
                              scale: errorBannerAnim.current.interpolate({
                                inputRange: [0, 1],
                                outputRange: [0.95, 1],
                              }),
                            },
                          ],
                        }
                      : undefined,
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
                </Animated.View>
              )}

              {/* Primary Action Button */}
              <Pressable
                onPress={handleSubmit}
                disabled={isBusy}
                style={({ pressed }) => [
                  shadows.intelligenceGlow,
                  styles.submitButton,
                  {
                    borderRadius: radii.pill,
                    backgroundColor: colors.accentCyan,
                  },
                  isBusy && styles.submitButtonDisabled,
                  pressed && !isBusy && styles.buttonPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Create account"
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
                      Creating Account...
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
                      Create Account
                    </Text>
                    <ArrowRight size={18} color={colors.onAccentCyan} strokeWidth={2.4} />
                  </View>
                )}
              </Pressable>
            </View>
          </Animated.View>

          {/* Bottom Navigation / Sign In Link */}
          <View style={styles.bottomRoutingContainer}>
            <Text style={[styles.haveAccountText, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
              Already have an account?
            </Text>
            <Pressable
              onPress={() => {
                if (!isBusy) {
                  router.push('/(auth)/login');
                }
              }}
              disabled={isBusy}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Sign in"
            >
              <Text style={[styles.signInLink, { fontFamily: fonts.bold, color: colors.accentCyan }]}>
                Sign In
              </Text>
            </Pressable>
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
    top: -60,
    left: '20%',
    width: 280,
    height: 280,
    borderRadius: 140,
    opacity: 0.7,
  },
  ambientGlowBottom: {
    position: 'absolute',
    bottom: -60,
    left: -40,
    width: 240,
    height: 240,
    borderRadius: 120,
    opacity: 0.65,
  },
  topHeaderBar: {
    width: '100%',
    borderBottomWidth: 1,
    zIndex: 10,
  },
  topHeaderInner: {
    width: '100%',
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    alignSelf: 'center',
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topHeaderTitle: {
    fontSize: 15,
  },
  avatarPlaceholder: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyboardAvoid: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 28,
    alignItems: 'center',
    alignSelf: 'center',
    width: '100%',
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 20,
  },
  diamondNodeWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    width: 72,
    height: 72,
  },
  diamondGlow: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 36,
  },
  diamondNodeBox: {
    width: 56,
    height: 56,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
  registerCard: {
    width: '100%',
    borderWidth: 1,
  },
  formGroup: {
    gap: 15,
  },
  fieldWrapper: {
    gap: 5,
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
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    paddingTop: 3,
  },
  ruleDotCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleText: {
    fontSize: 12,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingTop: 4,
    paddingBottom: 2,
  },
  checkboxTouchable: {
    paddingTop: 2,
  },
  customCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  termsTextCol: {
    flex: 1,
    gap: 3,
  },
  termsText: {
    fontSize: 12,
    lineHeight: 18,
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
    marginTop: 6,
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 20,
  },
  haveAccountText: {
    fontSize: 14,
  },
  signInLink: {
    fontSize: 14,
  },
});
