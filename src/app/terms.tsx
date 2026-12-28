import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, FileText } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

export default function TermsOfServiceScreen() {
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
            <FileText size={20} color={colors.accentBlue} strokeWidth={2.2} />
          </View>
          <Text style={[styles.title, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
            LifeOS Terms of Service
          </Text>
          <Text style={[styles.updated, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            Last updated: December 2026
          </Text>

          <Text style={[styles.sectionTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            1. Using LifeOS
          </Text>
          <Text style={[styles.body, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
            LifeOS is a personal productivity and life-management assistant for organizing tasks, schedules, and personal finances. You are responsible for keeping your account credentials secure.
          </Text>

          <Text style={[styles.sectionTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            2. AI Assistance
          </Text>
          <Text style={[styles.body, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
            LifeOS Copilot provides planning suggestions and draft actions for your review. Always review proposed tasks, events, and financial summaries before confirming.
          </Text>

          <Text style={[styles.sectionTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            3. Availability
          </Text>
          <Text style={[styles.body, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
            We strive to keep LifeOS reliable and available, and we may update features over time to improve performance and security.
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
