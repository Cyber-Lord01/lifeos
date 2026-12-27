import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, CheckCircle2, KeyRound, Mail } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { getApiBaseUrlCandidates } from '../../constants/api';

const resolveApiBase = () =>
  (typeof window !== 'undefined' && window.location?.origin) ||
  getApiBaseUrlCandidates()[0] ||
  '';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { colors, fonts, shadows } = useTheme();
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRequestCode = async () => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${resolveApiBase()}/api/v1/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.detail || 'Unable to send reset code right now.');
      } else {
        if (data?.reset_code) {
          setIssuedCode(String(data.reset_code));
          setCode(String(data.reset_code));
        }
        setStep('reset');
      }
    } catch {
      setError('Network error. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (code.trim().length !== 6) {
      setError('Enter the 6-digit reset code.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${resolveApiBase()}/api/v1/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          code: code.trim(),
          new_password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.detail || 'Invalid or expired reset code.');
      } else {
        setStep('done');
      }
    } catch {
      setError('Network error. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.surfaceSecondary }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <Pressable
            onPress={() => router.back()}
            style={styles.backRow}
            accessibilityRole="button"
            accessibilityLabel="Back to Sign In"
          >
            <ArrowLeft size={18} color={colors.textPrimary} strokeWidth={2.2} />
            <Text style={[styles.backText, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
              Back to Sign In
            </Text>
          </Pressable>

          <View
            style={[
              styles.card,
              shadows.subtle,
              {
                backgroundColor: colors.surfacePrimary,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View style={[styles.iconCircle, { backgroundColor: colors.blueTint }]}>
              {step === 'done' ? (
                <CheckCircle2 size={22} color={colors.success} strokeWidth={2.2} />
              ) : (
                <KeyRound size={20} color={colors.accentBlue} strokeWidth={2.2} />
              )}
            </View>

            <Text style={[styles.title, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
              {step === 'done' ? 'Password Updated' : 'Reset Your Password'}
            </Text>
            <Text style={[styles.subtitle, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
              {step === 'request'
                ? 'Enter the email linked to your LifeOS account to get a 6-digit reset code.'
                : step === 'reset'
                  ? 'Enter your 6-digit code and choose a new password (at least 8 characters).'
                  : 'Your password has been updated. You can now sign in with your new password.'}
            </Text>

            {issuedCode && step === 'reset' ? (
              <View style={[styles.infoBanner, { backgroundColor: colors.blueTint }]}>
                <Text style={[styles.infoText, { fontFamily: fonts.semiBold, color: colors.accentBlue }]}>
                  Your 6-digit reset code: {issuedCode}
                </Text>
              </View>
            ) : null}

            {error ? (
              <View style={[styles.errorBanner, { backgroundColor: colors.dangerTint }]}>
                <Text style={[styles.errorText, { fontFamily: fonts.medium, color: colors.danger }]}>
                  {error}
                </Text>
              </View>
            ) : null}

            {step === 'request' ? (
              <>
                <View style={styles.field}>
                  <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                    Email Address
                  </Text>
                  <View
                    style={[
                      styles.inputWrap,
                      {
                        backgroundColor: colors.surfaceSecondary,
                        borderColor: colors.borderSubtle,
                      },
                    ]}
                  >
                    <Mail size={16} color={colors.textMuted} strokeWidth={2} />
                    <TextInput
                      testID="forgot-password-email"
                      value={email}
                      onChangeText={setEmail}
                      placeholder="you@example.com"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      style={[styles.input, { fontFamily: fonts.regular, color: colors.textPrimary }]}
                    />
                  </View>
                </View>

                <Pressable
                  testID="forgot-password-send-btn"
                  onPress={handleRequestCode}
                  disabled={loading}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    {
                      backgroundColor: colors.textPrimary,
                      opacity: loading || pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.surfacePrimary} />
                  ) : (
                    <Text style={[styles.primaryBtnText, { fontFamily: fonts.semiBold, color: colors.surfacePrimary }]}>
                      Send Reset Code
                    </Text>
                  )}
                </Pressable>
              </>
            ) : step === 'reset' ? (
              <>
                <View style={styles.field}>
                  <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                    6-Digit Reset Code
                  </Text>
                  <TextInput
                    testID="forgot-password-code"
                    value={code}
                    onChangeText={setCode}
                    placeholder="123456"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={6}
                    style={[
                      styles.plainInput,
                      {
                        backgroundColor: colors.surfaceSecondary,
                        borderColor: colors.borderSubtle,
                        fontFamily: fonts.semiBold,
                        color: colors.textPrimary,
                      },
                    ]}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                    New Password
                  </Text>
                  <TextInput
                    testID="forgot-password-new-password"
                    value={newPassword}
                    onChangeText={setNewPassword}
                    placeholder="Minimum 8 characters"
                    placeholderTextColor={colors.textMuted}
                    secureTextEntry
                    style={[
                      styles.plainInput,
                      {
                        backgroundColor: colors.surfaceSecondary,
                        borderColor: colors.borderSubtle,
                        fontFamily: fonts.regular,
                        color: colors.textPrimary,
                      },
                    ]}
                  />
                </View>

                <Pressable
                  testID="forgot-password-submit-btn"
                  onPress={handleResetPassword}
                  disabled={loading}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    {
                      backgroundColor: colors.textPrimary,
                      opacity: loading || pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.surfacePrimary} />
                  ) : (
                    <Text style={[styles.primaryBtnText, { fontFamily: fonts.semiBold, color: colors.surfacePrimary }]}>
                      Reset Password
                    </Text>
                  )}
                </Pressable>
              </>
            ) : (
              <Pressable
                testID="forgot-password-back-login-btn"
                onPress={() => router.replace('/(auth)/login' as never)}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    backgroundColor: colors.textPrimary,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Text style={[styles.primaryBtnText, { fontFamily: fonts.semiBold, color: colors.surfacePrimary }]}>
                  Return to Sign In
                </Text>
              </Pressable>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 18,
  },
  backText: { fontSize: 14 },
  card: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 24,
    gap: 14,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 22, letterSpacing: -0.4 },
  subtitle: { fontSize: 14, lineHeight: 20 },
  infoBanner: {
    padding: 12,
    borderRadius: 14,
  },
  infoText: { fontSize: 13.5 },
  errorBanner: {
    padding: 12,
    borderRadius: 14,
  },
  errorText: { fontSize: 13 },
  field: { gap: 6 },
  label: { fontSize: 13 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  input: { flex: 1, fontSize: 14.5 },
  plainInput: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
  },
  primaryBtn: {
    borderRadius: 9999,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { fontSize: 15 },
});
