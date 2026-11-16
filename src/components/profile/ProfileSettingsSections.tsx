import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import {
  Moon,
  Clock,
  Shapes,
  Sun,
  BellRing,
  Brain,
  Vibrate,
  Share2,
  Shield,
  Fingerprint,
  CloudDownload,
  Headphones,
  LogOut,
  ChevronRight,
  Infinity as InfinityIcon,
} from 'lucide-react-native';
import { Colors, Fonts, BorderRadius } from '../../constants/theme';
import { AIPermissions, ProfileModalType, UserAIPreferences, UserProfile } from '../../types';
import { AI_PERMISSION_FIELDS } from '../../services/assistantService';

export type { ProfileModalType };

interface ProfileSettingsSectionsProps {
  user: UserProfile;
  isAuthenticated?: boolean;
  aiPermissions?: AIPermissions;
  aiPreferences?: UserAIPreferences;
  onOpenModal: (modalType: ProfileModalType) => void;
  onToggleSetting: (
    field:
      | 'focusModeTriggers'
      | 'smartBillWarnings'
      | 'hapticsEnabled'
      | 'biometricLockEnabled',
    nextValue: boolean
  ) => void;
  onSelectTheme: (theme: 'system' | 'light' | 'dark') => void;
}

interface StitchSwitchProps {
  value: boolean;
  onValueChange: (nextVal: boolean) => void;
  accessibilityLabel: string;
}

const StitchSwitch: React.FC<StitchSwitchProps> = ({
  value,
  onValueChange,
  accessibilityLabel,
}) => {
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      style={[
        styles.switchTrack,
        value ? styles.switchTrackActive : styles.switchTrackInactive,
      ]}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
    >
      <View
        style={[
          styles.switchThumb,
          value ? styles.switchThumbActive : styles.switchThumbInactive,
        ]}
      />
    </Pressable>
  );
};

export const ProfileSettingsSections: React.FC<ProfileSettingsSectionsProps> = ({
  user,
  isAuthenticated = false,
  aiPermissions,
  aiPreferences,
  onOpenModal,
  onToggleSetting,
  onSelectTheme,
}) => {
  const firstName = user.name.split(' ')[0] || 'Alex';

  const enabledAiCount = aiPermissions
    ? AI_PERMISSION_FIELDS.filter((field) => Boolean(aiPermissions[field])).length
    : 0;
  const aiPrivacySubtitle = isAuthenticated
    ? `${
        enabledAiCount > 0
          ? `${enabledAiCount} AI domain${enabledAiCount === 1 ? '' : 's'} enabled`
          : 'General AI chat only'
      } · ${aiPreferences?.timezone || 'UTC'}`
    : 'Sign in to manage AI permissions';

  const domainDisplayNames: Record<string, string> = {
    work: 'Work',
    health: 'Health',
    finance: 'Finance',
    personal: 'Personal',
  };

  const formattedDomains = user.activeDomains
    .map((d) => domainDisplayNames[d] || d)
    .join(', ');

  const activeIntegrations = user.connectedAccounts.filter((a) => a.connected);
  const integrationsSubtitle =
    activeIntegrations.length > 0
      ? activeIntegrations.map((a) => a.name).join(', ')
      : 'No active sandbox integrations';

  const morningBriefingSubtitle = user.morningBriefingEnabled
    ? `Delivered every day at ${user.morningBriefingTime}`
    : `Paused · Scheduled for ${user.morningBriefingTime}`;

  return (
    <View style={styles.sectionsContainer}>
      {/* SECTION 1: PERSONAL PREFERENCES */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionHeader}>PERSONAL PREFERENCES</Text>
        <View style={styles.sectionCard}>
          {/* Row 1: Daily Routine & Rhythm */}
          <Pressable
            onPress={() => onOpenModal('routine_rhythm')}
            style={({ pressed }) => [
              styles.rowButton,
              pressed && styles.rowPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Daily Routine and Rhythm"
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Moon size={17} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Daily Routine & Rhythm</Text>
                <Text style={styles.rowSubtitle}>
                  Wake {user.wakeTime} · Wind-down {user.windDownTime}
                </Text>
              </View>
            </View>
            <ChevronRight
              size={19}
              color={Colors.outlineVariant}
              strokeWidth={2}
            />
          </Pressable>

          {/* Row 2: Focus Mode Triggers */}
          <View style={styles.rowStatic}>
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Clock size={17} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Focus Mode Triggers</Text>
                <Text style={styles.rowSubtitle}>
                  Auto-silence during calendar meetings
                </Text>
              </View>
            </View>
            <StitchSwitch
              value={user.focusModeTriggers}
              onValueChange={(val) =>
                onToggleSetting('focusModeTriggers', val)
              }
              accessibilityLabel="Focus Mode Triggers"
            />
          </View>

          {/* Row 3: Life Domains & Spheres */}
          <Pressable
            onPress={() => onOpenModal('life_domains')}
            style={({ pressed }) => [
              styles.rowButton,
              pressed && styles.rowPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Life Domains and Spheres"
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Shapes size={17} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Life Domains & Spheres</Text>
                <Text style={styles.rowSubtitle}>
                  {user.activeDomains.length} active: {formattedDomains}
                </Text>
              </View>
            </View>
            <ChevronRight
              size={19}
              color={Colors.outlineVariant}
              strokeWidth={2}
            />
          </Pressable>
        </View>
      </View>

      {/* SECTION 2: NOTIFICATIONS & DIGEST */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionHeader}>NOTIFICATIONS & DIGEST</Text>
        <View style={styles.sectionCard}>
          {/* Row 1: Morning Audio & Card Briefing */}
          <Pressable
            onPress={() => onOpenModal('morning_briefing')}
            style={({ pressed }) => [
              styles.rowButton,
              pressed && styles.rowPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Morning Audio and Card Briefing"
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Sun size={17} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>
                  Morning Audio & Card Briefing
                </Text>
                <Text style={styles.rowSubtitle}>
                  {morningBriefingSubtitle}
                </Text>
              </View>
            </View>
            <ChevronRight
              size={19}
              color={Colors.outlineVariant}
              strokeWidth={2}
            />
          </Pressable>

          {/* Row 2: Smart Bill Due Warnings */}
          <View style={styles.rowStatic}>
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <BellRing size={17} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Smart Bill Due Warnings</Text>
                <Text style={styles.rowSubtitle}>
                  Proactive nudge 2 days prior
                </Text>
              </View>
            </View>
            <StitchSwitch
              value={user.smartBillWarnings}
              onValueChange={(val) =>
                onToggleSetting('smartBillWarnings', val)
              }
              accessibilityLabel="Smart Bill Due Warnings"
            />
          </View>

          {/* Row 3: Companion Proactive Insights */}
          <Pressable
            onPress={() => onOpenModal('companion_insights')}
            style={({ pressed }) => [
              styles.rowButton,
              pressed && styles.rowPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Companion Proactive Insights"
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Brain size={17} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>
                  Companion Proactive Insights
                </Text>
                <Text style={styles.rowSubtitle}>
                  Frequency: {user.companionInsightFrequency}
                </Text>
              </View>
            </View>
            <ChevronRight
              size={19}
              color={Colors.outlineVariant}
              strokeWidth={2}
            />
          </Pressable>
        </View>
      </View>

      {/* SECTION 3: APPEARANCE & EXPERIENCE */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionHeader}>APPEARANCE & EXPERIENCE</Text>
        <View style={styles.appearanceCard}>
          {/* Theme Segmented Control */}
          <View style={styles.themeBlock}>
            <Text style={styles.rowTitle}>Theme Environment</Text>
            <View style={styles.segmentedTrack}>
              {(
                [
                  { key: 'system', label: 'System' },
                  { key: 'light', label: 'Serene Light' },
                  { key: 'dark', label: 'Quiet Dark' },
                ] as const
              ).map((option) => {
                const isSelected = user.themePreference === option.key;
                return (
                  <Pressable
                    key={option.key}
                    onPress={() => onSelectTheme(option.key)}
                    style={[
                      styles.segmentOption,
                      isSelected && styles.segmentOptionActive,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`Theme ${option.label}`}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        isSelected && styles.segmentTextActive,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Tactile Haptics Toggle */}
          <View style={styles.hapticRow}>
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Vibrate size={17} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Tactile Haptics</Text>
                <Text style={styles.rowSubtitle}>
                  Subtle tap responses on completion
                </Text>
              </View>
            </View>
            <StitchSwitch
              value={user.hapticsEnabled}
              onValueChange={(val) => onToggleSetting('hapticsEnabled', val)}
              accessibilityLabel="Tactile Haptics"
            />
          </View>
        </View>
      </View>

      {/* SECTION 4: PRIVACY & INTEGRATION */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionHeader}>PRIVACY & INTEGRATION</Text>
        <View style={styles.sectionCard}>
          {/* Row 1: Connected Accounts */}
          <Pressable
            onPress={() => onOpenModal('connected_accounts')}
            style={({ pressed }) => [
              styles.rowButton,
              pressed && styles.rowPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Connected Accounts"
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Share2 size={17} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Connected Accounts</Text>
                <Text style={styles.rowSubtitle} numberOfLines={1}>
                  {integrationsSubtitle}
                </Text>
              </View>
            </View>
            <View style={styles.rightBadgeGroup}>
              <View style={styles.activeCountPill}>
                <Text style={styles.activeCountText}>
                  {activeIntegrations.length} Active
                </Text>
              </View>
              <ChevronRight
                size={19}
                color={Colors.outlineVariant}
                strokeWidth={2}
              />
            </View>
          </Pressable>

          {/* Row 2: AI Data & Privacy */}
          <Pressable
            onPress={() => onOpenModal('local_ai_privacy')}
            style={({ pressed }) => [
              styles.rowButton,
              pressed && styles.rowPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="AI Data and Privacy"
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Shield size={17} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>AI Data & Privacy</Text>
                <Text style={styles.rowSubtitle} numberOfLines={1}>
                  {aiPrivacySubtitle}
                </Text>
              </View>
            </View>
            <ChevronRight
              size={19}
              color={Colors.outlineVariant}
              strokeWidth={2}
            />
          </Pressable>

          {/* Row 3: Biometric App Lock */}
          <View style={styles.rowStatic}>
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Fingerprint
                  size={17}
                  color={Colors.primary}
                  strokeWidth={2}
                />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Biometric App Lock</Text>
                <Text style={styles.rowSubtitle}>
                  Require Face ID on launch
                </Text>
              </View>
            </View>
            <StitchSwitch
              value={user.biometricLockEnabled}
              onValueChange={(val) =>
                onToggleSetting('biometricLockEnabled', val)
              }
              accessibilityLabel="Biometric App Lock"
            />
          </View>
        </View>
      </View>

      {/* SECTION 5: ACCOUNT & DATA */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionHeader}>ACCOUNT & DATA</Text>
        <View style={styles.sectionCard}>
          {/* Row 1: Export Life Data & Backups */}
          <Pressable
            onPress={() => onOpenModal('export_backup')}
            style={({ pressed }) => [
              styles.rowButton,
              pressed && styles.rowPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Export Life Data and Backups"
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <CloudDownload
                  size={17}
                  color={Colors.primary}
                  strokeWidth={2}
                />
              </View>
              <Text style={styles.rowTitle}>Export Life Data & Backups</Text>
            </View>
            <ChevronRight
              size={19}
              color={Colors.outlineVariant}
              strokeWidth={2}
            />
          </Pressable>

          {/* Row 2: Help & Concierge Support */}
          <Pressable
            onPress={() => onOpenModal('help_support')}
            style={({ pressed }) => [
              styles.rowButton,
              pressed && styles.rowPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Help and Concierge Support"
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <Headphones
                  size={17}
                  color={Colors.primary}
                  strokeWidth={2}
                />
              </View>
              <Text style={styles.rowTitle}>Help & Concierge Support</Text>
            </View>
            <ChevronRight
              size={19}
              color={Colors.outlineVariant}
              strokeWidth={2}
            />
          </Pressable>
        </View>

        {/* Sign Out Action Button */}
        <View style={styles.signOutWrapper}>
          <Pressable
            onPress={() => onOpenModal('sign_out')}
            style={({ pressed }) => [
              styles.signOutButton,
              pressed && styles.signOutPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Sign Out of ${firstName}'s LifeOS`}
          >
            <LogOut size={17} color={Colors.error} strokeWidth={2.2} />
            <Text style={styles.signOutText}>
              Sign Out of {firstName}&apos;s LifeOS
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Version & Architecture Signature Footer */}
      <View style={styles.footer}>
        <View style={styles.footerVersionRow}>
          <InfinityIcon size={13} color={Colors.secondary} strokeWidth={2.2} />
          <Text style={styles.footerVersionText}>
            LifeOS v2.4.0 (Build 412)
          </Text>
        </View>
        <Text style={styles.footerTagline}>
          Designed for quiet clarity & mindful living
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  sectionsContainer: {
    flexDirection: 'column',
    gap: 26,
  },
  sectionBlock: {
    flexDirection: 'column',
    gap: 8,
  },
  sectionHeader: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.7,
    color: Colors.secondary,
    textTransform: 'uppercase',
    paddingHorizontal: 4,
    marginBottom: 2,
  },
  sectionCard: {
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.02,
    shadowRadius: 8,
    elevation: 1,
  },
  appearanceCard: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 16,
    padding: 18,
    gap: 16,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.02,
    shadowRadius: 8,
    elevation: 1,
  },
  rowButton: {
    paddingHorizontal: 16,
    paddingVertical: 21,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowStatic: {
    paddingHorizontal: 16,
    paddingVertical: 21,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowPressed: {
    backgroundColor: Colors.surfaceContainerLow,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 10,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: Colors.surfaceContainer, // #EBEDF9
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextCol: {
    flex: 1,
    flexDirection: 'column',
  },
  rowTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  rowSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
    marginTop: 1,
  },
  themeBlock: {
    flexDirection: 'column',
    gap: 8,
  },
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceContainer, // #EBEDF9
    borderRadius: 12,
    padding: 4,
    gap: 6,
  },
  segmentOption: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentOptionActive: {
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  segmentText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
  },
  segmentTextActive: {
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  hapticRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  rightBadgeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activeCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondaryContainer,
  },
  activeCountText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
  },
  switchTrack: {
    width: 44,
    height: 24,
    borderRadius: 12,
    padding: 2,
    justifyContent: 'center',
  },
  switchTrackActive: {
    backgroundColor: Colors.primary,
  },
  switchTrackInactive: {
    backgroundColor: Colors.surfaceContainerHighest,
  },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
    elevation: 2,
  },
  switchThumbActive: {
    alignSelf: 'flex-end',
  },
  switchThumbInactive: {
    alignSelf: 'flex-start',
  },
  signOutWrapper: {
    paddingTop: 12,
  },
  signOutButton: {
    width: '100%',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: Colors.surfaceContainerLow, // #F1F3FE
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  signOutPressed: {
    backgroundColor: Colors.errorContainer,
    opacity: 0.9,
  },
  signOutText: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    lineHeight: 18,
    color: Colors.error, // #BA1A1A
  },
  footer: {
    paddingTop: 10,
    paddingBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  footerVersionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  footerVersionText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
  footerTagline: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.outline,
  },
});
