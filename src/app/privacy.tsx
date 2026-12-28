import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, ShieldCheck } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

export default function PrivacyPolicyScreen() {
  const router = useRouter();
  const { colors, fonts } = useTheme();

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.surfaceSecondary }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Pressable onPress={() => router.back()} style={styles.backRow} accessibilityRole="button">
          <ArrowLeft size={18} color={colors.textPrimary} strokeWidth={2.2} />
          <Text style={[styles.backText, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
            Back
          </Text>
        </Pressable>

        <View style={[styles.card, { backgroundColor: colors.surfacePrimary, borderColor: colors.borderSubtle }]}>
          <View style={[styles.iconWrap, { backgroundColor: colors.blueTint }]}>
            <ShieldCheck size={20} color={colors.accentBlue} strokeWidth={2.2} />
          </View>
          <Text style={[styles.title, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
            LifeOS Privacy Policy
          </Text>
          <Text style={[styles.updated, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            Last updated: December 2026
          </Text>

          <Text style={[styles.sectionTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            1. Data We Store
          </Text>
          <Text style={[styles.body, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
            LifeOS stores your account email, hashed password (Argon2), tasks, calendar events, financial records, and Copilot conversation history so your workspace syncs reliably across sessions.
          </Text>

          <Text style={[styles.sectionTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            2. AI Privacy Controls
          </Text>
          <Text style={[styles.body, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
            You stay in full control of what LifeOS Copilot can access. Financial context is disabled by default and can be toggled anytime in Profile. Copilot never creates or modifies tasks or calendar events without your explicit confirmation.
          </Text>

          <Text style={[styles.sectionTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            3. Account Isolation & Deletion
          </Text>
          <Text style={[styles.body, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
            Your data is strictly isolated to your account. You can clear Copilot history or delete your data anytime from Profile settings.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 20, maxWidth: 640, width: '100%', alignSelf: 'center' },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 },
  backText: { fontSize: 14 },
  card: { borderRadius: 24, borderWidth: 1, padding: 22, gap: 10 },
  iconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, letterSpacing: -0.3 },
  updated: { fontSize: 12.5, marginBottom: 6 },
  sectionTitle: { fontSize: 15, marginTop: 6 },
  body: { fontSize: 14, lineHeight: 21 },
});
