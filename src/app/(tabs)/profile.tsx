import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Compass } from 'lucide-react-native';
import * as SafeAreaContext from 'react-native-safe-area-context';

import { ScreenContainer } from '../../components/common/ScreenContainer';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { SpotlightAnchor } from '../../components/learning/SpotlightAnchor';
import { useLearning } from '../../context/LearningContext';
import {
  getActiveCurrency,
  setActiveCurrency,
  subscribeCurrencyChange,
  SUPPORTED_CURRENCIES,
} from '../../utils/currencyUtils';
import { ProfileTopBar } from '../../components/profile/ProfileTopBar';
import { ProfileIdentityCard } from '../../components/profile/ProfileIdentityCard';
import {
  ProfileModalType,
  ProfileSettingsSections,
} from '../../components/profile/ProfileSettingsSections';
import { ProfileActionModals } from '../../components/profile/ProfileActionModals';
import {
  FloatingUndoToast,
  SpringEntrance,
} from '../../components/ui/MotionPrimitives';
import { Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { useTheme } from '../../context/ThemeContext';
import { getFloatingControlBottom } from '../../components/navigation/navConfig';
import { isValidProfileModalType } from '../../types';

export default function ProfileScreen() {
  const router = useRouter();
  const insets =
    typeof SafeAreaContext.useSafeAreaInsets === 'function'
      ? SafeAreaContext.useSafeAreaInsets()
      : { top: 0, bottom: 0, left: 0, right: 0 };
  const { colors, isDesktop, setPreference } = useTheme();
  const { openHelpCentre, completedCount, totalCount } = useLearning();
  const toastBottom = getFloatingControlBottom(insets.bottom, isDesktop) + 56;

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
  const [currencyCode, setCurrencyCode] = useState<string>(() => getActiveCurrency());

  useEffect(() => {
    return subscribeCurrencyChange((next) => setCurrencyCode(next));
  }, []);
  const lastConsumedRouteModalRef = useRef<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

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
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setFeedbackMessage(message);
    toastTimerRef.current = setTimeout(() => {
      setFeedbackMessage((current) => (current === message ? null : current));
    }, 3000);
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
        ? 'Focus Mode auto-silence enabled'
        : 'Focus Mode auto-silence paused',
      smartBillWarnings: nextValue
        ? 'Smart Bill Warnings enabled'
        : 'Smart Bill Warnings paused',
      hapticsEnabled: nextValue ? 'Tactile Haptics enabled' : 'Tactile Haptics muted',
      biometricLockEnabled: nextValue
        ? 'Biometric App Lock saved'
        : 'Biometric App Lock disabled',
    };

    showFeedback(labelMap[field]);
  };

  const handleSelectTheme = (theme: 'system' | 'light' | 'dark') => {
    setPreference(theme);
    updateUserProfile({ themePreference: theme });
    if (theme === 'light') {
      showFeedback('Apple Studio Silver (Light) active');
    } else if (theme === 'dark') {
      showFeedback('Matte Studio Graphite (Dark) active');
    } else {
      showFeedback('Theme synced with System');
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.backgroundPrimary }]}>
      <ScreenContainer themed contentContainerStyle={styles.scrollContent}>
        {/* 1. Compact Floating Header Pill */}
        <SpringEntrance delayMs={0} offsetY={12}>
          <ProfileTopBar
            onEditProfilePress={() => setActiveModal('edit_profile')}
            onNotificationsPress={() => setActiveModal('morning_briefing')}
          />
        </SpringEntrance>

        {/* 2. Sculpted Identity Card */}
        <SpringEntrance delayMs={55} offsetY={14}>
          <ProfileIdentityCard
            user={user}
            onEditPress={() => setActiveModal('edit_profile')}
          />
        </SpringEntrance>

        {/* 3. Grouped Apple Settings Cards (with Live Theme Switcher) */}
        <SpringEntrance delayMs={110} offsetY={16}>
          <ProfileSettingsSections
            user={user}
            isAuthenticated={isAuthenticated}
            aiPermissions={aiPermissions}
            aiPreferences={aiPreferences}
            onOpenModal={(modalType) => setActiveModal(modalType)}
            onToggleSetting={handleToggleSetting}
            onSelectTheme={handleSelectTheme}
          />
        </SpringEntrance>

        {/* 4. Currency Selector (Auto-detected + Manual Override) */}
        <SpringEntrance delayMs={130} offsetY={16}>
          <SpotlightAnchor id="profile-currency-card">
            <View
              testID="profile-currency-card"
              style={{
                padding: 16,
                borderRadius: 22,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
                backgroundColor: colors.surfacePrimary,
                marginTop: 12,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontWeight: '600', fontSize: 14, color: colors.textPrimary }}>
                  Currency
                </Text>
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  Auto-detected · {currencyCode}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {SUPPORTED_CURRENCIES.map((c) => {
                  const selected = c.code === currencyCode;
                  return (
                    <Pressable
                      key={c.code}
                      testID={`profile-currency-${c.code}`}
                      onPress={() => {
                        setActiveCurrency(c.code);
                        showFeedback(`Currency set to ${c.label}`);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${c.label}`}
                      style={({ pressed }) => ({
                        paddingVertical: 7,
                        paddingHorizontal: 12,
                        borderRadius: 9999,
                        borderWidth: 1,
                        borderColor: selected ? colors.accentBlue : colors.borderSubtle,
                        backgroundColor: selected ? colors.accentBlue : colors.surfaceSecondary,
                        opacity: pressed ? 0.8 : 1,
                      })}
                    >
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight: '600',
                          color: selected ? '#FFFFFF' : colors.textPrimary,
                        }}
                      >
                        {c.symbol.trim()} {c.code}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </SpotlightAnchor>
        </SpringEntrance>

        {/* 5. Interactive Learning Centre & Guides */}
        <SpringEntrance delayMs={140} offsetY={16}>
          <SpotlightAnchor id="profile-replay-app-tour-btn">
            <Pressable
              testID="profile-replay-app-tour-btn"
              onPress={() => openHelpCentre({ tab: 'guides' })}
              accessibilityRole="button"
              accessibilityLabel={`Learning Centre and Guides, ${completedCount} of ${totalCount} completed`}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                paddingVertical: 14,
                paddingHorizontal: 18,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
                backgroundColor: colors.surfacePrimary,
                marginTop: 12,
                opacity: pressed ? 0.78 : 1,
              })}
            >
              <Compass size={16} color={colors.accentBlue} strokeWidth={2.2} />
              <Text
                style={{
                  fontWeight: '600',
                  fontSize: 14,
                  color: colors.textPrimary,
                }}
              >
                Learning Centre & Guides ({completedCount}/{totalCount})
              </Text>
            </Pressable>
          </SpotlightAnchor>
        </SpringEntrance>
      </ScreenContainer>

      {/* Floating Copilot Trigger */}
      <FloatingCopilotPill />

      {/* Dark Floating Feedback Toast */}
      <FloatingUndoToast
        testID="profile-feedback-toast"
        visible={Boolean(feedbackMessage)}
        message={feedbackMessage || ''}
        bottomOffset={toastBottom}
      />

      {/* Interactive Profile Action Modals */}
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
        onOpenHelpCentre={() => openHelpCentre({ tab: 'guides' })}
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 64,
  },
});
