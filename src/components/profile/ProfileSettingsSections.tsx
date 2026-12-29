import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import {
  BellRing,
  Brain,
  ChevronRight,
  Clock,
  CloudDownload,
  Fingerprint,
  Headphones,
  LogOut,
  Moon,
  Shapes,
  Share2,
  Shield,
  Sun,
  Vibrate,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { AIPermissions, ProfileModalType, UserAIPreferences, UserProfile } from '../../types';
import { AI_PERMISSION_FIELDS } from '../../services/assistantService';
import { SlidingSegmentedControl } from '../ui/MotionPrimitives';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';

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

const THEME_OPTIONS = [
  { key: 'light' as const, label: 'Light' },
  { key: 'dark' as const, label: 'Dark' },
  { key: 'system' as const, label: 'System' },
];

const AppleSwitch: React.FC<{
  value: boolean;
  onValueChange: (nextVal: boolean) => void;
  accessibilityLabel: string;
}> = ({ value, onValueChange, accessibilityLabel }) => {
  const { colors } = useTheme();
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      style={[
        styles.switchTrack,
        {
          backgroundColor: value ? colors.success : colors.surfaceTertiary,
        },
        webPointer,
      ]}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
    >
      <View
        style={[
          styles.switchThumb,
          {
            alignSelf: value ? 'flex-end' : 'flex-start',
          },
        ]}
      />
    </Pressable>
  );
};

interface SettingsRowProps {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  right?: React.ReactNode;
  isLast?: boolean;
  danger?: boolean;
  testID?: string;
}

const SettingsRow: React.FC<SettingsRowProps> = ({
  icon,
  title,
  subtitle,
  onPress,
  right,
  isLast = false,
  danger = false,
  testID,
}) => {
  const { colors, fonts } = useTheme();
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const content = (
    <View
      style={[
        styles.rowInner,
        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
      ]}
    >
      <View style={[styles.rowIconBox, { backgroundColor: colors.surfaceSecondary }]}>
        {icon}
      </View>
      <View style={styles.rowTextCol}>
        <Text
          numberOfLines={1}
          style={[
            styles.rowTitle,
            {
              fontFamily: fonts.medium,
              color: danger ? colors.danger : colors.textPrimary,
            },
          ]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={1}
            style={[
              styles.rowSubtitle,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ?? <ChevronRight size={16} color={colors.textMuted} strokeWidth={2} />}
    </View>
  );

  if (!onPress) {
    return (
      <View testID={testID} style={styles.rowContainer}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.rowContainer,
        webPointer,
        pressed && { opacity: 0.72 },
      ]}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      {content}
    </Pressable>
  );
};

/**
 * Grouped iOS-style 26px Apple Studio settings cards with live Theme Switcher.
 */
export const ProfileSettingsSections: React.FC<ProfileSettingsSectionsProps> = ({
  user,
  isAuthenticated = false,
  aiPermissions,
  aiPreferences,
  onOpenModal,
  onToggleSetting,
  onSelectTheme,
}) => {
  const { colors, fonts, radii, shadows, preference } = useTheme();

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
      : 'No active integrations';

  const morningBriefingSubtitle = user.morningBriefingEnabled
    ? `Daily at ${user.morningBriefingTime}`
    : `Paused · ${user.morningBriefingTime}`;

  const cardStyle = [
    styles.sectionCard,
    shadows.subtle,
    {
      backgroundColor: colors.surfacePrimary,
      borderColor: colors.borderSubtle,
      borderRadius: radii.card,
    },
  ];

  return (
    <View style={styles.sectionsContainer}>
      {/* 1. APPEARANCE & THEME */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.sectionHeader, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Appearance
        </Text>
        <View style={[...cardStyle, styles.themeCardPadding]}>
          <View style={styles.themeRowHeader}>
            <Text style={[styles.rowTitle, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
              Theme
            </Text>
            <Text style={[styles.rowSubtitle, { fontFamily: fonts.regular, color: colors.textMuted }]}>
              Applies across all screens
            </Text>
          </View>
          <SpotlightAnchor id="profile-theme-segmented">
            <SlidingSegmentedControl
              testID="profile-theme-segmented"
              options={THEME_OPTIONS}
              value={preference}
              onChange={onSelectTheme}
              style={styles.fullWidthSeg}
            />
          </SpotlightAnchor>
        </View>
      </View>

      {/* 2. AI & COPILOT */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.sectionHeader, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          AI & Copilot
        </Text>
        <View style={cardStyle}>
          <SpotlightAnchor id="profile-row-ai-permissions">
            <SettingsRow
              testID="profile-row-ai-permissions"
              icon={<Shield size={16} color={colors.accentBlue} strokeWidth={2} />}
              title="AI Data & Privacy"
              subtitle={aiPrivacySubtitle}
              onPress={() => onOpenModal('local_ai_privacy')}
            />
          </SpotlightAnchor>
          <SettingsRow
            icon={<Brain size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Companion Insights"
            subtitle={`${user.companionInsightFrequency} frequency`}
            onPress={() => onOpenModal('companion_insights')}
          />
          <SettingsRow
            icon={<Share2 size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Connected Accounts"
            subtitle={integrationsSubtitle}
            onPress={() => onOpenModal('connected_accounts')}
            isLast
          />
        </View>
      </View>

      {/* 3. RHYTHM & NOTIFICATIONS */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.sectionHeader, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Rhythm & Notifications
        </Text>
        <View style={cardStyle}>
          <SettingsRow
            icon={<Moon size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Daily Routine & Rhythm"
            subtitle={`${user.wakeTime} – ${user.windDownTime}`}
            onPress={() => onOpenModal('routine_rhythm')}
          />
          <SettingsRow
            icon={<Shapes size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Active Life Domains"
            subtitle={formattedDomains || 'All domains'}
            onPress={() => onOpenModal('life_domains')}
          />
          <SettingsRow
            icon={<Sun size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Morning Briefing"
            subtitle={morningBriefingSubtitle}
            onPress={() => onOpenModal('morning_briefing')}
          />
          <SettingsRow
            icon={<Clock size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Focus Mode Auto-Silence"
            subtitle="Quiet alerts during meetings"
            right={
              <AppleSwitch
                value={user.focusModeTriggers}
                onValueChange={(v) => onToggleSetting('focusModeTriggers', v)}
                accessibilityLabel="Toggle Focus Mode Auto-Silence"
              />
            }
          />
          <SettingsRow
            icon={<BellRing size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Smart Bill Warnings"
            subtitle="Alert 2 days before due date"
            right={
              <AppleSwitch
                value={user.smartBillWarnings}
                onValueChange={(v) => onToggleSetting('smartBillWarnings', v)}
                accessibilityLabel="Toggle Smart Bill Warnings"
              />
            }
          />
          <SettingsRow
            icon={<Vibrate size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Tactile Haptics"
            right={
              <AppleSwitch
                value={user.hapticsEnabled}
                onValueChange={(v) => onToggleSetting('hapticsEnabled', v)}
                accessibilityLabel="Toggle Tactile Haptics"
              />
            }
            isLast
          />
        </View>
      </View>

      {/* 4. DATA, SECURITY & ACCOUNT */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.sectionHeader, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Data & Account
        </Text>
        <View style={cardStyle}>
          <SettingsRow
            icon={<Fingerprint size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Biometric App Lock"
            right={
              <AppleSwitch
                value={user.biometricLockEnabled}
                onValueChange={(v) => onToggleSetting('biometricLockEnabled', v)}
                accessibilityLabel="Toggle Biometric App Lock"
              />
            }
          />
          <SettingsRow
            icon={<CloudDownload size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Export & Privacy Data"
            subtitle="Download JSON snapshot"
            onPress={() => onOpenModal('export_backup')}
          />
          <SettingsRow
            icon={<Headphones size={16} color={colors.textPrimary} strokeWidth={2} />}
            title="Help & About LifeOS"
            onPress={() => onOpenModal('help_support')}
          />
          <SettingsRow
            testID="profile-sign-out-row"
            icon={<LogOut size={16} color={colors.danger} strokeWidth={2} />}
            title="Sign Out"
            onPress={() => onOpenModal('sign_out')}
            danger
            isLast
          />
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  sectionsContainer: {
    gap: 18,
  },
  sectionBlock: {
    gap: 7,
  },
  sectionHeader: {
    fontSize: 12,
    lineHeight: 16,
    paddingHorizontal: 6,
  },
  sectionCard: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  themeCardPadding: {
    padding: 16,
    gap: 12,
  },
  themeRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fullWidthSeg: {
    alignSelf: 'stretch',
    justifyContent: 'space-between',
  },
  rowContainer: {
    paddingHorizontal: 16,
  },
  rowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
  },
  rowIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  rowTitle: {
    fontSize: 14.5,
    lineHeight: 19,
  },
  rowSubtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  switchTrack: {
    width: 44,
    height: 26,
    borderRadius: 13,
    padding: 3,
    justifyContent: 'center',
  },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
});
