import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Circle } from 'react-native-svg';
import {
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Check,
} from 'lucide-react-native';
import { Fonts } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { ApiError } from '../../services/apiClient';

export default function RegisterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { register, isLoading: isGlobalLoading } = useLifeOS();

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

  const isPasswordMinLength = password.length >= 8;
  const isConfirmMatching = confirmPassword.length > 0 && password === confirmPassword;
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

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      {/* Background Ambient Radial Glow Accents */}
      <View style={styles.ambientGlowTop} pointerEvents="none" />
      <View style={styles.ambientGlowBottom} pointerEvents="none" />

      {/* Top Header Bar */}
      <View style={styles.topHeader}>
        <Pressable
          onPress={() => router.back()}
          disabled={isBusy}
          style={styles.backButton}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={20} color="#64748B" strokeWidth={2.2} />
        </Pressable>

        <Text style={styles.topHeaderTitle}>Create Account</Text>

        <View style={styles.avatarPlaceholder}>
          <User size={16} color="#64748B" />
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.keyboardAvoid}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Brand Symbol & Aura Header */}
          <View style={styles.brandContainer}>
            <View style={styles.diamondNodeWrapper}>
              <View style={styles.diamondGlow} />
              <View style={styles.diamondNodeBox}>
                <Svg width={32} height={32} viewBox="0 0 32 32" fill="none">
                  <Circle
                    cx={16}
                    cy={16}
                    r={13}
                    stroke="#38BDF8"
                    strokeWidth={1.8}
                    strokeDasharray="4 2"
                    opacity={0.45}
                  />
                  <Path
                    d="M16 6L24 16L16 26L8 16L16 6Z"
                    fill="#38BDF8"
                    fillOpacity={0.16}
                    stroke="#3B82F6"
                    strokeWidth={1.8}
                    strokeLinejoin="round"
                  />
                  <Circle cx={16} cy={16} r={3} fill="#3B82F6" />
                </Svg>
              </View>
            </View>

            <Text style={styles.headline}>Create Your Account.</Text>
            <Text style={styles.subhead}>
              Start building a more organised, productive, and intentional life.
            </Text>
          </View>

          {/* Registration Module Card */}
          <View style={styles.registerCard}>
            <View style={styles.formGroup}>
              {/* Full Name Field */}
              <View style={styles.fieldWrapper}>
                <View style={styles.fieldHeaderRow}>
                  <Text style={styles.fieldLabel}>Full Name</Text>
                  {fullNameError && <Text style={styles.inlineErrorText}>{fullNameError}</Text>}
                </View>

                <View
                  testID="lifeos-input-group"
                  style={[
                    styles.inputContainer,
                    focusedInput === 'fullName' && styles.inputContainerFocused,
                    Boolean(fullNameError) && styles.inputContainerError,
                  ]}
                >
                  <User
                    size={19}
                    color={focusedInput === 'fullName' ? '#3B82F6' : '#64748B'}
                    style={styles.leadingIcon}
                  />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Enter your full name"
                    placeholderTextColor="#94A3B8"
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
                  <Text style={styles.fieldLabel}>Email Address</Text>
                  {emailError && <Text style={styles.inlineErrorText}>{emailError}</Text>}
                </View>

                <View
                  testID="lifeos-input-group"
                  style={[
                    styles.inputContainer,
                    focusedInput === 'email' && styles.inputContainerFocused,
                    Boolean(emailError) && styles.inputContainerError,
                  ]}
                >
                  <Mail
                    size={19}
                    color={focusedInput === 'email' ? '#3B82F6' : '#64748B'}
                    style={styles.leadingIcon}
                  />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Enter your email address"
                    placeholderTextColor="#94A3B8"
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
                  <Text style={styles.fieldLabel}>Password</Text>
                  {passwordError && <Text style={styles.inlineErrorText}>{passwordError}</Text>}
                </View>

                <View
                  testID="lifeos-input-group"
                  style={[
                    styles.inputContainer,
                    focusedInput === 'password' && styles.inputContainerFocused,
                    Boolean(passwordError) && styles.inputContainerError,
                  ]}
                >
                  <Lock
                    size={19}
                    color={focusedInput === 'password' ? '#3B82F6' : '#64748B'}
                    style={styles.leadingIcon}
                  />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Create a password"
                    placeholderTextColor="#94A3B8"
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
                      <EyeOff size={19} color="#64748B" />
                    ) : (
                      <Eye size={19} color="#64748B" />
                    )}
                  </Pressable>
                </View>

                {/* Live 8-Character Password Requirement Indicator */}
                <View style={styles.ruleRow}>
                  <View
                    style={[
                      styles.ruleDotCircle,
                      isPasswordMinLength && styles.ruleDotCircleActive,
                    ]}
                  >
                    {isPasswordMinLength && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                  </View>
                  <Text
                    style={[
                      styles.ruleText,
                      isPasswordMinLength && styles.ruleTextActive,
                    ]}
                  >
                    Password must contain at least 8 characters.
                  </Text>
                </View>
              </View>

              {/* Confirm Password Field */}
              <View style={styles.fieldWrapper}>
                <View style={styles.fieldHeaderRow}>
                  <Text style={styles.fieldLabel}>Confirm Password</Text>
                  {confirmPasswordError && (
                    <Text style={styles.inlineErrorText}>{confirmPasswordError}</Text>
                  )}
                </View>

                <View
                  testID="lifeos-input-group"
                  style={[
                    styles.inputContainer,
                    focusedInput === 'confirmPassword' && styles.inputContainerFocused,
                    (Boolean(confirmPasswordError) || isConfirmMismatched) &&
                      styles.inputContainerError,
                  ]}
                >
                  <Lock
                    size={19}
                    color={focusedInput === 'confirmPassword' ? '#3B82F6' : '#64748B'}
                    style={styles.leadingIcon}
                  />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Confirm your password"
                    placeholderTextColor="#94A3B8"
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
                      <EyeOff size={19} color="#64748B" />
                    ) : (
                      <Eye size={19} color="#64748B" />
                    )}
                  </Pressable>
                </View>

                {isConfirmMismatched && !confirmPasswordError && (
                  <Text style={styles.inlineErrorText}>Passwords do not match.</Text>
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
                      agreeTerms && styles.customCheckboxChecked,
                      Boolean(termsError) && styles.customCheckboxError,
                    ]}
                  >
                    {agreeTerms && <Check size={13} color="#FFFFFF" strokeWidth={2.8} />}
                  </View>
                </Pressable>

                <View style={styles.termsTextCol}>
                  <Text style={styles.termsText}>
                    I agree to the{' '}
                    <Text onPress={handleTermsInfo} style={styles.termsLink}>
                      Terms of Service
                    </Text>{' '}
                    and{' '}
                    <Text onPress={handleTermsInfo} style={styles.termsLink}>
                      Privacy Policy
                    </Text>
                    .
                  </Text>
                  {termsError && <Text style={styles.inlineErrorText}>{termsError}</Text>}
                </View>
              </View>

              {/* Error Notice Banner */}
              {errorMessage && (
                <View style={styles.errorNoticeBanner}>
                  <AlertCircle size={16} color="#E11D48" />
                  <Text style={styles.errorNoticeText}>{errorMessage}</Text>
                </View>
              )}

              {/* Primary Action Button with Glow */}
              <Pressable
                onPress={handleSubmit}
                disabled={isBusy}
                style={({ pressed }) => [
                  styles.submitButton,
                  isBusy && styles.submitButtonDisabled,
                  pressed && !isBusy && styles.buttonPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Create account"
              >
                {/* Specular Highlight */}
                <View style={styles.specularHighlight} />

                {isBusy ? (
                  <View style={styles.buttonContentRow}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text style={styles.submitButtonText}>Creating Account...</Text>
                  </View>
                ) : (
                  <View style={styles.buttonContentRow}>
                    <Text style={styles.submitButtonText}>Create Account</Text>
                    <ArrowRight size={18} color="#FFFFFF" strokeWidth={2.4} />
                  </View>
                )}
              </Pressable>
            </View>
          </View>

          {/* Bottom Navigation / Sign In Link */}
          <View style={styles.bottomRoutingContainer}>
            <Text style={styles.haveAccountText}>Already have an account?</Text>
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
              <Text style={styles.signInLink}>Sign In</Text>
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
    backgroundColor: '#F8FAFC',
    position: 'relative',
  },
  ambientGlowTop: {
    position: 'absolute',
    top: -60,
    left: '20%',
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(59, 130, 246, 0.08)',
  },
  ambientGlowBottom: {
    position: 'absolute',
    bottom: -60,
    left: -40,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(56, 189, 248, 0.06)',
  },
  topHeader: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(226, 232, 240, 0.8)',
    backgroundColor: 'rgba(248, 250, 252, 0.85)',
    zIndex: 10,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topHeaderTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    color: '#0F172A',
  },
  avatarPlaceholder: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E2E8F0',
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
    maxWidth: 440,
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
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
  },
  diamondNodeBox: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 3,
  },
  headline: {
    fontFamily: Fonts.bold,
    fontSize: 26,
    lineHeight: 33,
    color: '#0F172A',
    letterSpacing: -0.4,
    marginBottom: 6,
    textAlign: 'center',
  },
  subhead: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: '#64748B',
    textAlign: 'center',
    maxWidth: 290,
  },
  registerCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 20,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 18,
    elevation: 2,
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
  },
  fieldLabel: {
    fontFamily: Fonts.medium,
    fontSize: 13,
    color: '#0F172A',
  },
  inlineErrorText: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: '#E11D48',
  },
  inputContainer: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#8492A6',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  inputContainerFocused: {
    borderColor: '#3B82F6',
    backgroundColor: '#FFFFFF',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 1,
  },
  inputContainerError: {
    borderColor: '#E11D48',
  },
  leadingIcon: {
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    paddingVertical: 0,
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: '#0F172A',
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
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleDotCircleActive: {
    backgroundColor: '#3B82F6',
    borderColor: '#3B82F6',
  },
  ruleText: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: '#64748B',
  },
  ruleTextActive: {
    color: '#2563EB',
    fontFamily: Fonts.medium,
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
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customCheckboxChecked: {
    backgroundColor: '#3B82F6',
    borderColor: '#3B82F6',
  },
  customCheckboxError: {
    borderColor: '#E11D48',
  },
  termsTextCol: {
    flex: 1,
    gap: 3,
  },
  termsText: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: '#64748B',
  },
  termsLink: {
    fontFamily: Fonts.semiBold,
    color: '#3B82F6',
  },
  errorNoticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FFE4E6',
  },
  errorNoticeText: {
    flex: 1,
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    color: '#9F1239',
  },
  submitButton: {
    position: 'relative',
    height: 48,
    borderRadius: 24,
    backgroundColor: '#3B82F6',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 3,
    overflow: 'hidden',
    marginTop: 6,
  },
  specularHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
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
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    color: '#FFFFFF',
  },
  buttonPressed: {
    opacity: 0.85,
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
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: '#64748B',
  },
  signInLink: {
    fontFamily: Fonts.bold,
    fontSize: 14,
    color: '#3B82F6',
  },
});
