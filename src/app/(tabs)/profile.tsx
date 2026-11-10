import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { CheckCircle2 } from 'lucide-react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { ProfileTopBar } from '../../components/profile/ProfileTopBar';
import { ProfileIdentityCard } from '../../components/profile/ProfileIdentityCard';
import {
  ProfileSettingsSections,
  ProfileModalType,
} from '../../components/profile/ProfileSettingsSections';
import { ProfileActionModals } from '../../components/profile/ProfileActionModals';
import { Colors, Fonts, Spacing, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

export default function ProfileScreen() {
  const router = useRouter();
  const {
    user,
    tasks,
    events,
    bills,
    transactions,
    updateUserProfile,
    toggleConnectedAccount,
    clearCompanionHistory,
    resetProfileAndPreferences,
    exportLifeDataJson,
  } = useLifeOS();

  const [activeModal, setActiveModal] = useState<ProfileModalType | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const showFeedback = (message: string) => {
    setFeedbackMessage(message);
    setTimeout(() => {
      setFeedbackMessage((current) => (current === message ? null : current));
    }, 3200);
  };

  const handleToggleSetting = (
    field:
      | 'focusModeTriggers'
      | 'smartBillWarnings'
      | 'hapticsEnabled'
      | 'biometricLockEnabled',
    nextValue: boolean
  ) => {
    updateUserProfile({ [field]: nextValue });

    const labelMap: Record<typeof field, string> = {
      focusModeTriggers: nextValue
        ? 'Focus Mode auto-silence enabled for meetings'
        : 'Focus Mode auto-silence disabled',
      smartBillWarnings: nextValue
        ? 'Smart Bill Due Warnings enabled (2 days prior)'
        : 'Smart Bill Due Warnings paused',
      hapticsEnabled: nextValue
        ? 'Tactile Haptics enabled'
        : 'Tactile Haptics muted',
      biometricLockEnabled: nextValue
        ? 'Biometric App Lock preference saved (enforced on native builds)'
        : 'Biometric App Lock disabled',
    };

    showFeedback(labelMap[field]);
  };

  const handleSelectTheme = (theme: 'system' | 'light' | 'dark') => {
    updateUserProfile({ themePreference: theme });
    if (theme === 'light') {
      showFeedback('Theme Environment: Serene Light active');
    } else if (theme === 'system') {
      showFeedback(
        'Theme Environment: System saved (Serene Light palette active)'
      );
    } else {
      showFeedback(
        'Theme Environment: Quiet Dark preference saved (Serene Light palette active)'
      );
    }
  };

  return (
    <>
      <ScreenContainer contentContainerStyle={styles.scrollContent}>
        {/* 1. Top Application Bar */}
        <ProfileTopBar
          onEditProfilePress={() => setActiveModal('edit_profile')}
          onNotificationsPress={() => setActiveModal('morning_briefing')}
        />

        {/* Transient Feedback Toast Banner */}
        {feedbackMessage && (
          <View style={styles.feedbackBanner}>
            <CheckCircle2 size={15} color={Colors.primary} strokeWidth={2.2} />
            <Text style={styles.feedbackText}>{feedbackMessage}</Text>
          </View>
        )}

        {/* 2. Profile Identity Card & Quick Vitality Metrics Grid */}
        <ProfileIdentityCard
          user={user}
          onEditPress={() => setActiveModal('edit_profile')}
        />

        {/* 3. Five Settings Sections, Sign Out Button & Version Footer */}
        <ProfileSettingsSections
          user={user}
          onOpenModal={(modal) => setActiveModal(modal)}
          onToggleSetting={handleToggleSetting}
          onSelectTheme={handleSelectTheme}
        />
      </ScreenContainer>

      {/* 4. Floating Copilot Trigger */}
      <FloatingCopilotPill />

      {/* 5. Interactive Settings & Confirmation Modals */}
      <ProfileActionModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        user={user}
        tasksCount={tasks.length}
        eventsCount={events.length}
        billsCount={bills.length}
        transactionsCount={transactions.length}
        onUpdateProfile={updateUserProfile}
        onToggleConnectedAccount={toggleConnectedAccount}
        onClearCompanionHistory={clearCompanionHistory}
        onResetProfileAndPreferences={resetProfileAndPreferences}
        onExportLifeDataJson={exportLifeDataJson}
        onOpenCopilot={() => router.push('/copilot' as any)}
        onFeedbackBanner={showFeedback}
      />
    </>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 56,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.secondaryContainer,
    marginBottom: 12,
  },
  feedbackText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSecondaryContainer,
    flex: 1,
  },
});
