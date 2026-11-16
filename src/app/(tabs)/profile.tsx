import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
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
import { isValidProfileModalType } from '../../types';

export default function ProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ openModal?: string | string[] }>();
  const rawOpenModalParam = Array.isArray(params?.openModal)
    ? params.openModal[0]
    : params?.openModal;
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
    isAuthenticated,
    signOut,
    replayOnboarding,
    aiPermissions,
    aiPreferences,
    isAiSettingsLoading,
    isAiPermissionsSaving,
    isAiPreferencesSaving,
    aiSettingsError,
    loadAiPermissions,
    loadAiPreferences,
    updateAiPermissions,
    updateAiPreferences,
    clearAiSettingsError,
    pendingProfileModal,
    consumePendingProfileModal,
  } = useLifeOS();

  const handleReloadAiSettings = async () => {
    await Promise.all([loadAiPermissions(), loadAiPreferences()]);
  };

  const [activeModal, setActiveModal] = useState<ProfileModalType | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const lastConsumedRouteModalRef = useRef<string | null>(null);

  useEffect(() => {
    if (!rawOpenModalParam) {
      lastConsumedRouteModalRef.current = null;
    }

    const fromContext = pendingProfileModal ? consumePendingProfileModal() : null;
    const validContextModal = isValidProfileModalType(fromContext) ? fromContext : null;

    let validRouteModal: ProfileModalType | null = null;
    if (rawOpenModalParam && lastConsumedRouteModalRef.current !== rawOpenModalParam) {
      lastConsumedRouteModalRef.current = rawOpenModalParam;
      if (isValidProfileModalType(rawOpenModalParam)) {
        validRouteModal = rawOpenModalParam;
      }
      if (typeof (router as any)?.setParams === 'function') {
        try {
          (router as any).setParams({ openModal: undefined });
        } catch {
          // Ignore if router stub cannot mutate search params
        }
      }
    }

    const targetModal = validContextModal ?? validRouteModal;
    if (targetModal) {
      setActiveModal((current) => (current === targetModal ? current : targetModal));
    }
  }, [pendingProfileModal, rawOpenModalParam, consumePendingProfileModal, router]);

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
          isAuthenticated={isAuthenticated}
          aiPermissions={aiPermissions}
          aiPreferences={aiPreferences}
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
        onSignOut={isAuthenticated ? () => void signOut() : undefined}
        onReplayOnboarding={() => void replayOnboarding()}
        onExportLifeDataJson={exportLifeDataJson}
        onOpenCopilot={() => router.push('/copilot' as any)}
        onFeedbackBanner={showFeedback}
        isAuthenticated={isAuthenticated}
        aiPermissions={aiPermissions}
        aiPreferences={aiPreferences}
        isAiSettingsLoading={isAiSettingsLoading}
        isAiPermissionsSaving={isAiPermissionsSaving}
        isAiPreferencesSaving={isAiPreferencesSaving}
        aiSettingsError={aiSettingsError}
        onUpdateAiPermissions={updateAiPermissions}
        onUpdateAiPreferences={updateAiPreferences}
        onReloadAiSettings={handleReloadAiSettings}
        onClearAiSettingsError={clearAiSettingsError}
      />
    </>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 68,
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
