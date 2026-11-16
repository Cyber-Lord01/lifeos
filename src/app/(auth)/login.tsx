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
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react-native';
import { Fonts } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { ApiError } from '../../services/apiClient';

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { login, isLoading: isGlobalLoading } = useLifeOS();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [focusedInput, setFocusedInput] = useState<'email' | 'password' | null>(null);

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
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      {/* Background Ambient Radial Glow Accents */}
      <View style={styles.ambientGlowTop} pointerEvents="none" />
      <View style={styles.ambientGlowBottom} pointerEvents="none" />

      <KeyboardAvoidingView
        style={styles.keyboardAvoid}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top Brand Identity & Ambient Glow */}
          <View style={styles.brandContainer}>
            {/* Diffuse Core Glow with Node Symbol */}
            <View style={styles.nodeWrapper}>
              <View style={styles.diffuseGlowOuter} />
              <View style={styles.diffuseGlowInner} />
              <View style={styles.nodeCircle}>
                <Svg width={32} height={32} viewBox="0 0 32 32" fill="none">
                  <Path
                    d="M8 16C8 12.6863 10.6863 10 14 10C16.2091 10 18.1408 11.196 19.1623 12.9818C19.7891 14.078 20.8434 16 22 16C24.2091 16 26 17.7909 26 20C26 22.2091 24.2091 24 22 24C19.7909 24 17.8592 22.804 16.8377 21.0182C16.2109 19.922 15.1566 18 14 18C11.7909 18 10 16.2091 10 14"
                    stroke="#3B82F6"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <Circle cx={14} cy={10} r={1.5} fill="#38BDF8" />
                  <Circle cx={22} cy={24} r={1.5} fill="#38BDF8" />
                  <Circle cx={16} cy={16} r={2} fill="#2563EB" />
                </Svg>
              </View>
            </View>

            {/* LifeOS Core Status Badge */}
            <View style={styles.statusBadge}>
              <View style={styles.statusBadgeDot} />
              <Text style={styles.statusBadgeText}>LifeOS Core 4.2</Text>
            </View>

            {/* Headline and Narrative */}
            <Text style={styles.headline}>Welcome Back.</Text>
            <Text style={styles.subhead}>
              Your personal space is ready. Sign in and continue where you left off.
            </Text>
          </View>

          {/* Login Module Card */}
          <View style={styles.loginCard}>
            {/* Form Fields */}
            <View style={styles.formGroup}>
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
                    placeholder="Enter your password"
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
                      <EyeOff size={19} color="#64748B" />
                    ) : (
                      <Eye size={19} color="#64748B" />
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
                    <Text style={styles.forgotPasswordText}>Forgot Password?</Text>
                  </Pressable>
                </View>
              </View>

              {/* Error Notice Banner */}
              {errorMessage && (
                <View style={styles.errorNoticeBanner}>
                  <AlertCircle size={16} color="#E11D48" />
                  <Text style={styles.errorNoticeText}>{errorMessage}</Text>
                </View>
              )}

              {/* Primary Action Button */}
              <Pressable
                onPress={handleSubmit}
                disabled={isBusy}
                style={({ pressed }) => [
                  styles.submitButton,
                  isBusy && styles.submitButtonDisabled,
                  pressed && !isBusy && styles.buttonPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Sign in"
              >
                {/* Specular Top Highlight */}
                <View style={styles.specularHighlight} />

                {isBusy ? (
                  <View style={styles.buttonContentRow}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text style={styles.submitButtonText}>Authenticating...</Text>
                  </View>
                ) : (
                  <View style={styles.buttonContentRow}>
                    <Text style={styles.submitButtonText}>Sign In</Text>
                    <ArrowRight size={18} color="#FFFFFF" strokeWidth={2.4} />
                  </View>
                )}
              </Pressable>
            </View>
          </View>

          {/* Bottom Routing & Hardware Vault Trust Badge */}
          <View style={styles.bottomRoutingContainer}>
            {/* Create Account Link */}
            <View style={styles.createAccountRow}>
              <Text style={styles.noAccountText}>Don&apos;t have an account?</Text>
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
                <Text style={styles.createAccountLink}>Create Account</Text>
              </Pressable>
            </View>

            {/* Security Trust Badge */}
            <View style={styles.trustBadgePill}>
              <ShieldCheck size={15} color="#3B82F6" strokeWidth={2.4} />
              <Text style={styles.trustBadgeText}>Secure Token Storage</Text>
              <View style={styles.trustDot} />
              <Text style={styles.trustBadgeText}>Protected Vault</Text>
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
    backgroundColor: '#F8FAFC',
    position: 'relative',
  },
  ambientGlowTop: {
    position: 'absolute',
    top: -80,
    left: '20%',
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(59, 130, 246, 0.08)',
  },
  ambientGlowBottom: {
    position: 'absolute',
    bottom: -60,
    right: -40,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(56, 189, 248, 0.06)',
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
    maxWidth: 440,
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
    backgroundColor: 'rgba(59, 130, 246, 0.16)',
  },
  diffuseGlowInner: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(56, 189, 248, 0.22)',
  },
  nodeCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 3,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 9999,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    marginBottom: 12,
  },
  statusBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#3B82F6',
  },
  statusBadgeText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: '#3B82F6',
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
  loginCard: {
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
    gap: 16,
  },
  fieldWrapper: {
    gap: 6,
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
  forgotPasswordRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingTop: 2,
  },
  forgotPasswordText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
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
    marginTop: 4,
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
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: '#64748B',
  },
  createAccountLink: {
    fontFamily: Fonts.bold,
    fontSize: 14,
    color: '#3B82F6',
  },
  trustBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 9999,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: 'rgba(191, 219, 254, 0.7)',
  },
  trustBadgeText: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: '#475569',
  },
  trustDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: '#94A3B8',
  },
});
