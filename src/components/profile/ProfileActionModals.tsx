import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Platform,
  View,
  Text,
  Modal,
  Pressable,
  TextInput,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import {
  X,
  Check,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Shield,
  Sparkles,
  CloudDownload,
  LogOut,
  Trash2,
  Compass,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import type { ThemeColors } from '../../constants/designTokens';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';
import {
  UserProfile,
  LifeDomain,
  CompanionInsightFrequency,
  AIPermissionField,
  AIPermissions,
  AIPermissionsUpdate,
  UserAIPreferences,
} from '../../types';
import {
  DEFAULT_AI_PERMISSIONS,
  DEFAULT_AI_PREFERENCES,
  formatAiSettingsError,
  getDeviceIanaTimezone,
  isValidIanaTimezone,
} from '../../services/assistantService';
import { ProfileModalType } from './ProfileSettingsSections';

interface ProfileActionModalsProps {
  activeModal: ProfileModalType | null;
  onClose: () => void;
  user: UserProfile;
  tasksCount: number;
  eventsCount: number;
  billsCount: number;
  transactionsCount: number;
  onUpdateProfile: (updates: Partial<UserProfile>) => void;
  onToggleConnectedAccount: (integrationId: string) => void;
  onClearCompanionHistory: () => void;
  onResetProfileAndPreferences: () => void;
  /**
   * Ordinary sign out for authenticated sessions (non-destructive).
   * When omitted (guest/local-only mode), Sign Out falls back to the local reset.
   */
  onSignOut?: () => void;
  onReplayOnboarding?: () => void;
  onOpenHelpCentre?: () => void;
  onExportLifeDataJson: () => string;
  onOpenCopilot: () => void;
  onFeedbackBanner: (message: string) => void;
  isAuthenticated?: boolean;
  aiPermissions?: AIPermissions;
  aiPreferences?: UserAIPreferences;
  isAiSettingsLoading?: boolean;
  isAiPermissionsSaving?: boolean;
  isAiPreferencesSaving?: boolean;
  aiSettingsError?: string | null;
  onUpdateAiPermissions?: (updates: AIPermissionsUpdate) => Promise<AIPermissions>;
  onUpdateAiPreferences?: (timezone: string) => Promise<UserAIPreferences>;
  onReloadAiSettings?: () => Promise<void>;
  onClearAiSettingsError?: () => void;
}

const WAKE_TIME_OPTIONS = ['6:30 AM', '7:00 AM', '7:30 AM', '8:00 AM', '8:30 AM'];
const WIND_DOWN_OPTIONS = ['9:30 PM', '10:00 PM', '10:30 PM', '11:00 PM'];
const BRIEFING_TIME_OPTIONS = ['7:00 AM', '7:30 AM', '8:00 AM', '8:30 AM', '9:00 AM'];
const TIER_OPTIONS = [
  'LifeOS Pro Member',
  'LifeOS Studio Member',
  'LifeOS Essential',
];
const MIND_SCORE_OPTIONS = ['Calm', 'Focused', 'Balanced', 'Energized'];
const INSIGHT_FREQUENCY_OPTIONS: {
  value: CompanionInsightFrequency;
  description: string;
}[] = [
  {
    value: 'Calm & Balanced',
    description: 'High-confidence schedule & bill nudges at natural pauses.',
  },
  {
    value: 'Essential Only',
    description: 'Only urgent conflicts and bills due within 24 hours.',
  },
  {
    value: 'Proactive & Detailed',
    description: 'Deeper daily alignment suggestions across all active spheres.',
  },
  {
    value: 'Paused',
    description: 'No automatic banners; assistant responds only when asked.',
  },
];

const AI_PERMISSION_CONTROLS: {
  field: AIPermissionField;
  kind: 'read' | 'write';
  title: string;
  description: string;
}[] = [
  {
    field: 'allow_finance_context',
    kind: 'read',
    title: 'Finance-Context Access',
    description:
      'Controls whether LifeOS Copilot may read your spending summaries, budgets, bills, and transactions. Tasks and Calendar are enabled by default, and every change still asks for your confirmation.',
  },
];

const ALL_DOMAINS: { key: LifeDomain; label: string; subtitle: string }[] = [
  {
    key: 'work',
    label: 'Work',
    subtitle: 'Deep work blocks, product roadmaps & leadership syncs',
  },
  {
    key: 'health',
    label: 'Health',
    subtitle: 'Morning rituals, Zone 2 cardio, tennis & recovery',
  },
  {
    key: 'finance',
    label: 'Finance',
    subtitle: 'Monthly budget, bill reminders & subscription tracking',
  },
  {
    key: 'personal',
    label: 'Personal',
    subtitle: 'Life admin, family milestones & evening wind-down',
  },
  {
    key: 'growth',
    label: 'Growth',
    subtitle: 'Learning, reading, skill building & reflection',
  },
];

export const ProfileActionModals: React.FC<ProfileActionModalsProps> = ({
  activeModal,
  onClose,
  user,
  tasksCount,
  eventsCount,
  billsCount,
  transactionsCount,
  onUpdateProfile,
  onToggleConnectedAccount,
  onClearCompanionHistory,
  onResetProfileAndPreferences,
  onSignOut,
  onReplayOnboarding,
  onOpenHelpCentre,
  onExportLifeDataJson,
  onOpenCopilot,
  onFeedbackBanner,
  isAuthenticated = false,
  aiPermissions = DEFAULT_AI_PERMISSIONS,
  aiPreferences = DEFAULT_AI_PREFERENCES,
  isAiSettingsLoading = false,
  isAiPermissionsSaving = false,
  isAiPreferencesSaving = false,
  aiSettingsError = null,
  onUpdateAiPermissions,
  onUpdateAiPreferences,
  onReloadAiSettings,
  onClearAiSettingsError,
}) => {
  const { colors, fonts, radii, isDark, prefersReducedMotion } = useTheme();
  const Colors = useMemo(
    () => ({
      primary: colors.accentBlue,
      onPrimary: colors.onAccentCyan,
      error: colors.danger,
      onError: '#FFFFFF',
      secondary: colors.textSecondary,
      outline: colors.textMuted,
      onSurfaceVariant: colors.textSecondary,
    }),
    [colors]
  );
  const styles = useMemo(
    () => createStyles(colors, fonts, radii, isDark),
    [colors, fonts, radii, isDark]
  );
  const sheetY = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (!activeModal || !HAS_ANIMATED || prefersReducedMotion || !sheetY.current) return;
    sheetY.current.setValue(36);
    Animated.spring(sheetY.current, {
      toValue: 0,
      stiffness: 260,
      damping: 26,
      mass: 0.9,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [activeModal, prefersReducedMotion]);
  const [nameInput, setNameInput] = useState(user.name);
  const [emailInput, setEmailInput] = useState(user.email);
  const [tierInput, setTierInput] = useState(user.tier);
  const [mindScoreInput, setMindScoreInput] = useState(user.mindScoreLabel);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Explicit confirmation states for sensitive/destructive actions
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [pendingDisconnectId, setPendingDisconnectId] = useState<string | null>(
    null
  );
  const [showJsonPreview, setShowJsonPreview] = useState(false);

  // AI Data, Permissions & Timezone Preferences state
  const [savingPermissionField, setSavingPermissionField] =
    useState<AIPermissionField | null>(null);
  const [aiPrivacyLocalError, setAiPrivacyLocalError] = useState<string | null>(null);
  const [aiPrivacyLocalSuccess, setAiPrivacyLocalSuccess] = useState<string | null>(null);
  const [timezoneInput, setTimezoneInput] = useState(aiPreferences.timezone || 'UTC');
  const prevActiveModalRef = useRef<ProfileModalType | null>(null);

  useEffect(() => {
    const justOpenedAiModal =
      activeModal === 'local_ai_privacy' &&
      prevActiveModalRef.current !== 'local_ai_privacy';
    prevActiveModalRef.current = activeModal;

    if (activeModal === 'edit_profile') {
      setNameInput(user.name);
      setEmailInput(user.email);
      setTierInput(user.tier);
      setMindScoreInput(user.mindScoreLabel);
      setValidationError(null);
    }
    if (justOpenedAiModal) {
      setAiPrivacyLocalError(null);
      setAiPrivacyLocalSuccess(null);
      setSavingPermissionField(null);
      setTimezoneInput(aiPreferences.timezone || 'UTC');
      onClearAiSettingsError?.();
      if (isAuthenticated && onReloadAiSettings) {
        void onReloadAiSettings();
      }
    }
    setConfirmClearChat(false);
    setConfirmResetAll(false);
    setConfirmSignOut(false);
    setPendingDisconnectId(null);
    setShowJsonPreview(false);
  }, [activeModal, user, isAuthenticated]);

  useEffect(() => {
    if (activeModal === 'local_ai_privacy') {
      setTimezoneInput(aiPreferences.timezone || 'UTC');
    }
  }, [activeModal, aiPreferences.timezone]);

  if (!activeModal) return null;

  const firstName = user.name.split(' ')[0] || 'Alex';
  const deviceTimezone = getDeviceIanaTimezone();
  const savedTimezone = aiPreferences.timezone || 'UTC';
  const displayedAiError = aiPrivacyLocalError || aiSettingsError;

  const handleToggleAiPermission = async (
    field: AIPermissionField,
    nextValue: boolean
  ) => {
    if (
      !isAuthenticated ||
      !onUpdateAiPermissions ||
      isAiSettingsLoading ||
      isAiPermissionsSaving
    ) {
      return;
    }

    setAiPrivacyLocalError(null);
    setAiPrivacyLocalSuccess(null);
    onClearAiSettingsError?.();
    setSavingPermissionField(field);

    try {
      const updated = await onUpdateAiPermissions({ [field]: nextValue });
      const meta = AI_PERMISSION_CONTROLS.find((item) => item.field === field);
      const label = meta ? meta.title : field;
      const msg = `${label} ${updated[field] ? 'enabled' : 'disabled'}.`;
      setAiPrivacyLocalSuccess(msg);
      onFeedbackBanner(msg);
    } catch (err) {
      setAiPrivacyLocalError(
        formatAiSettingsError(err, 'Unable to update AI permission right now.')
      );
    } finally {
      setSavingPermissionField(null);
    }
  };

  const handleSaveTimezone = async (targetTimezone: string) => {
    if (
      !isAuthenticated ||
      !onUpdateAiPreferences ||
      isAiSettingsLoading ||
      isAiPreferencesSaving
    ) {
      return;
    }

    const cleaned = targetTimezone.trim();
    setAiPrivacyLocalError(null);
    setAiPrivacyLocalSuccess(null);
    onClearAiSettingsError?.();

    if (!isValidIanaTimezone(cleaned)) {
      setAiPrivacyLocalError(
        'Unsupported or invalid IANA timezone. Use a canonical name such as UTC, America/New_York, or Europe/London.'
      );
      return;
    }

    try {
      const updated = await onUpdateAiPreferences(cleaned);
      setTimezoneInput(updated.timezone);
      const msg = `AI timezone preference saved: ${updated.timezone}`;
      setAiPrivacyLocalSuccess(msg);
      onFeedbackBanner(msg);
    } catch (err) {
      setAiPrivacyLocalError(
        formatAiSettingsError(
          err,
          'Unable to save AI timezone preference right now.'
        )
      );
    }
  };

  const handleSaveProfile = () => {
    const trimmedName = nameInput.trim();
    const trimmedEmail = emailInput.trim();
    if (trimmedName.length < 2) {
      setValidationError('Please enter a valid display name (at least 2 characters).');
      return;
    }
    if (!trimmedEmail.includes('@') || !trimmedEmail.includes('.')) {
      setValidationError('Please enter a valid email address.');
      return;
    }
    onUpdateProfile({
      name: trimmedName,
      email: trimmedEmail,
      tier: tierInput,
      mindScoreLabel: mindScoreInput,
    });
    onFeedbackBanner(`Profile updated for ${trimmedName}`);
    onClose();
  };

  const handleToggleDomain = (domainKey: LifeDomain) => {
    const exists = user.activeDomains.includes(domainKey);
    if (exists && user.activeDomains.length <= 1) {
      setValidationError('At least 1 Life Domain must remain active.');
      return;
    }
    setValidationError(null);
    const nextDomains = exists
      ? user.activeDomains.filter((d) => d !== domainKey)
      : [...user.activeDomains, domainKey];
    onUpdateProfile({ activeDomains: nextDomains });
  };

  const renderModalContent = () => {
    switch (activeModal) {
      case 'edit_profile':
        return (
          <View style={styles.sheetBody}>
            <Text style={styles.sheetDescription}>
              Changes to your display name and profile are persisted on-device
              and reflected immediately across your Dashboard and AI Companion.
            </Text>

            {validationError && (
              <View style={styles.errorBanner}>
                <AlertTriangle size={15} color={Colors.error} />
                <Text style={styles.errorBannerText}>{validationError}</Text>
              </View>
            )}

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>DISPLAY NAME</Text>
              <TextInput
                value={nameInput}
                onChangeText={(txt) => {
                  setNameInput(txt);
                  setValidationError(null);
                }}
                placeholder="Alex Mercer"
                placeholderTextColor={Colors.outline}
                style={styles.textInput}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>EMAIL ADDRESS</Text>
              <TextInput
                value={emailInput}
                onChangeText={(txt) => {
                  setEmailInput(txt);
                  setValidationError(null);
                }}
                placeholder="alex.mercer@mindfuldesign.co"
                placeholderTextColor={Colors.outline}
                keyboardType="email-address"
                autoCapitalize="none"
                style={styles.textInput}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>MEMBERSHIP TIER</Text>
              <View style={styles.chipWrap}>
                {TIER_OPTIONS.map((t) => {
                  const selected = tierInput === t;
                  return (
                    <Pressable
                      key={t}
                      onPress={() => setTierInput(t)}
                      style={[
                        styles.choiceChip,
                        selected && styles.choiceChipSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.choiceChipText,
                          selected && styles.choiceChipTextSelected,
                        ]}
                      >
                        {t}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>MIND SCORE STATUS</Text>
              <View style={styles.chipWrap}>
                {MIND_SCORE_OPTIONS.map((score) => {
                  const selected = mindScoreInput === score;
                  return (
                    <Pressable
                      key={score}
                      onPress={() => setMindScoreInput(score)}
                      style={[
                        styles.choiceChip,
                        selected && styles.choiceChipSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.choiceChipText,
                          selected && styles.choiceChipTextSelected,
                        ]}
                      >
                        {score}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.actionFooterRow}>
              <Pressable onPress={onClose} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveProfile}
                style={styles.primaryButton}
              >
                <Text style={styles.primaryButtonText}>Save Changes</Text>
              </Pressable>
            </View>
          </View>
        );

      case 'routine_rhythm':
        return (
          <View style={styles.sheetBody}>
            <Text style={styles.sheetDescription}>
              Set your daily wake and wind-down boundaries so LifeOS aligns
              focus blocks and evening routines around your energy.
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>MORNING WAKE TIME</Text>
              <View style={styles.chipWrap}>
                {WAKE_TIME_OPTIONS.map((time) => {
                  const selected = user.wakeTime === time;
                  return (
                    <Pressable
                      key={time}
                      onPress={() => {
                        onUpdateProfile({ wakeTime: time });
                        onFeedbackBanner(`Wake time set to ${time}`);
                      }}
                      style={[
                        styles.choiceChip,
                        selected && styles.choiceChipSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.choiceChipText,
                          selected && styles.choiceChipTextSelected,
                        ]}
                      >
                        {time}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>EVENING WIND-DOWN TIME</Text>
              <View style={styles.chipWrap}>
                {WIND_DOWN_OPTIONS.map((time) => {
                  const selected = user.windDownTime === time;
                  return (
                    <Pressable
                      key={time}
                      onPress={() => {
                        onUpdateProfile({ windDownTime: time });
                        onFeedbackBanner(`Wind-down set to ${time}`);
                      }}
                      style={[
                        styles.choiceChip,
                        selected && styles.choiceChipSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.choiceChipText,
                          selected && styles.choiceChipTextSelected,
                        ]}
                      >
                        {time}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Pressable onPress={onClose} style={styles.fullWidthPrimaryBtn}>
              <Text style={styles.primaryButtonText}>Done</Text>
            </Pressable>
          </View>
        );

      case 'life_domains':
        return (
          <View style={styles.sheetBody}>
            <Text style={styles.sheetDescription}>
              Choose which Life Domains are active in your daily planning and
              digest summaries.
            </Text>

            {validationError && (
              <View style={styles.errorBanner}>
                <AlertTriangle size={15} color={Colors.error} />
                <Text style={styles.errorBannerText}>{validationError}</Text>
              </View>
            )}

            <View style={styles.listStack}>
              {ALL_DOMAINS.map((domain) => {
                const isActive = user.activeDomains.includes(domain.key);
                return (
                  <Pressable
                    key={domain.key}
                    onPress={() => handleToggleDomain(domain.key)}
                    style={[
                      styles.optionCard,
                      isActive && styles.optionCardSelected,
                    ]}
                  >
                    <View style={styles.optionTextCol}>
                      <Text style={styles.optionTitle}>{domain.label}</Text>
                      <Text style={styles.optionSubtitle}>
                        {domain.subtitle}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.checkCircle,
                        isActive && styles.checkCircleActive,
                      ]}
                    >
                      {isActive && (
                        <Check size={14} color={Colors.onPrimary} strokeWidth={2.5} />
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Pressable onPress={onClose} style={styles.fullWidthPrimaryBtn}>
              <Text style={styles.primaryButtonText}>Done</Text>
            </Pressable>
          </View>
        );

      case 'morning_briefing':
        return (
          <View style={styles.sheetBody}>
            <Text style={styles.sheetDescription}>
              Configure when your daily Morning Audio & Card Briefing is
              prepared on this device.
            </Text>

            <Pressable
              onPress={() => {
                const next = !user.morningBriefingEnabled;
                onUpdateProfile({ morningBriefingEnabled: next });
                onFeedbackBanner(
                  next
                    ? `Morning briefing enabled for ${user.morningBriefingTime}`
                    : 'Morning briefing paused'
                );
              }}
              style={[
                styles.optionCard,
                user.morningBriefingEnabled && styles.optionCardSelected,
              ]}
            >
              <View style={styles.optionTextCol}>
                <Text style={styles.optionTitle}>
                  Daily Morning Briefing Delivery
                </Text>
                <Text style={styles.optionSubtitle}>
                  {user.morningBriefingEnabled
                    ? `Active · Delivered at ${user.morningBriefingTime}`
                    : 'Paused · Tap to re-enable daily delivery'}
                </Text>
              </View>
              <View
                style={[
                  styles.checkCircle,
                  user.morningBriefingEnabled && styles.checkCircleActive,
                ]}
              >
                {user.morningBriefingEnabled && (
                  <Check size={14} color={Colors.onPrimary} strokeWidth={2.5} />
                )}
              </View>
            </Pressable>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>DELIVERY TIME</Text>
              <View style={styles.chipWrap}>
                {BRIEFING_TIME_OPTIONS.map((time) => {
                  const selected = user.morningBriefingTime === time;
                  return (
                    <Pressable
                      key={time}
                      onPress={() => {
                        onUpdateProfile({
                          morningBriefingTime: time,
                          morningBriefingEnabled: true,
                        });
                        onFeedbackBanner(`Briefing scheduled for ${time}`);
                      }}
                      style={[
                        styles.choiceChip,
                        selected && styles.choiceChipSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.choiceChipText,
                          selected && styles.choiceChipTextSelected,
                        ]}
                      >
                        {time}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Pressable onPress={onClose} style={styles.fullWidthPrimaryBtn}>
              <Text style={styles.primaryButtonText}>Done</Text>
            </Pressable>
          </View>
        );

      case 'companion_insights':
        return (
          <View style={styles.sheetBody}>
            <Text style={styles.sheetDescription}>
              Control how often the AI Assistant Companion surfaces proactive
              scheduling and financial insights.
            </Text>

            <View style={styles.listStack}>
              {INSIGHT_FREQUENCY_OPTIONS.map((opt) => {
                const selected = user.companionInsightFrequency === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => {
                      onUpdateProfile({ companionInsightFrequency: opt.value });
                      onFeedbackBanner(
                        `Companion insights set to ${opt.value}`
                      );
                    }}
                    style={[
                      styles.optionCard,
                      selected && styles.optionCardSelected,
                    ]}
                  >
                    <View style={styles.optionTextCol}>
                      <Text style={styles.optionTitle}>{opt.value}</Text>
                      <Text style={styles.optionSubtitle}>
                        {opt.description}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.checkCircle,
                        selected && styles.checkCircleActive,
                      ]}
                    >
                      {selected && (
                        <Check size={14} color={Colors.onPrimary} strokeWidth={2.5} />
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Pressable onPress={onClose} style={styles.fullWidthPrimaryBtn}>
              <Text style={styles.primaryButtonText}>Done</Text>
            </Pressable>
          </View>
        );

      case 'connected_accounts':
        return (
          <View style={styles.sheetBody}>
            <View style={styles.honestyCallout}>
              <Shield size={16} color={Colors.primary} />
              <Text style={styles.honestyCalloutText}>
                Local-First Architecture Note: Live external OAuth and Plaid
                cloud webhooks require a backend server. These feeds currently
                operate as local on-device sandbox integrations.
              </Text>
            </View>

            <View style={styles.listStack}>
              {user.connectedAccounts.map((acc) => {
                const isPendingDisconnect = pendingDisconnectId === acc.id;
                return (
                  <View key={acc.id} style={styles.integrationItemCard}>
                    <View style={styles.integrationTopRow}>
                      <View style={styles.optionTextCol}>
                        <Text style={styles.optionTitle}>{acc.name}</Text>
                        <Text style={styles.optionSubtitle}>
                          {acc.category} · {acc.statusNote}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          if (acc.connected) {
                            setPendingDisconnectId(acc.id);
                          } else {
                            onToggleConnectedAccount(acc.id);
                            onFeedbackBanner(
                              `${acc.name} sandbox feed connected`
                            );
                          }
                        }}
                        style={[
                          styles.statusBadgeBtn,
                          acc.connected
                            ? styles.statusBadgeConnected
                            : styles.statusBadgeDisconnected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeBtnText,
                            acc.connected
                              ? styles.statusTextConnected
                              : styles.statusTextDisconnected,
                          ]}
                        >
                          {acc.connected ? 'Active' : 'Paused'}
                        </Text>
                      </Pressable>
                    </View>

                    {isPendingDisconnect && (
                      <View style={styles.inlineConfirmationBox}>
                        <Text style={styles.inlineConfirmText}>
                          Disconnect {acc.name} local sandbox feed?
                        </Text>
                        <View style={styles.inlineConfirmBtns}>
                          <Pressable
                            onPress={() => setPendingDisconnectId(null)}
                            style={styles.inlineCancelBtn}
                          >
                            <Text style={styles.inlineCancelText}>Keep</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => {
                              onToggleConnectedAccount(acc.id);
                              setPendingDisconnectId(null);
                              onFeedbackBanner(`${acc.name} feed paused`);
                            }}
                            style={styles.inlineDangerBtn}
                          >
                            <Text style={styles.inlineDangerText}>
                              Confirm Disconnect
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>

            <Pressable onPress={onClose} style={styles.fullWidthPrimaryBtn}>
              <Text style={styles.primaryButtonText}>Done</Text>
            </Pressable>
          </View>
        );

      case 'local_ai_privacy':
        return (
          <View style={styles.sheetBody}>
            {/* Honest External AI & Backend Consent Disclosure */}
            <View style={styles.honestyCallout}>
              <Shield size={16} color={Colors.primary} />
              <Text style={styles.honestyCalloutText}>
                How LifeOS AI Processes Data: LifeOS AI Companion uses LifeOS
                Copilot (an external hosted AI service) to respond to your
                prompts. Server-verified backend permissions control which
                personal domains AI tools can read when answering you. Enabled
                information may be processed by LifeOS Copilot during a
                request. You can revoke any permission below at any time to
                stop future AI access—disabling a permission stops future
                access on LifeOS, though it does not delete information already
                processed by an external service.
              </Text>
            </View>

            {displayedAiError ? (
              <View style={styles.errorBanner} accessibilityLiveRegion="polite">
                <AlertTriangle size={15} color={Colors.error} />
                <Text style={styles.errorBannerText}>{displayedAiError}</Text>
              </View>
            ) : null}

            {aiPrivacyLocalSuccess ? (
              <View style={styles.successBanner} accessibilityLiveRegion="polite">
                <CheckCircle2 size={15} color={Colors.primary} />
                <Text style={styles.successBannerText}>
                  {aiPrivacyLocalSuccess}
                </Text>
              </View>
            ) : null}

            {!isAuthenticated ? (
              <View style={styles.honestyCallout}>
                <AlertTriangle size={16} color={Colors.secondary} />
                <Text style={styles.honestyCalloutText}>
                  Sign in to view and manage your backend AI domain permissions
                  and timezone preference.
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.fieldGroup}>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.fieldLabel}>AI CONTEXT PERMISSIONS</Text>
                    {isAiSettingsLoading ? (
                      <View style={styles.statusInlineRow}>
                        <ActivityIndicator size="small" color={Colors.primary} />
                        <Text style={styles.statusInlineText}>Loading...</Text>
                      </View>
                    ) : isAiPermissionsSaving ? (
                      <View style={styles.statusInlineRow}>
                        <ActivityIndicator size="small" color={Colors.primary} />
                        <Text style={styles.statusInlineText}>Saving...</Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.listStack}>
                    {/* Baseline General Conversation Disclosure */}
                    <View style={styles.permissionCard}>
                      <View style={styles.optionTextCol}>
                        <Text style={styles.optionTitle}>
                          General AI Conversation
                        </Text>
                        <Text style={styles.optionSubtitle}>
                          Always available when signed in for general questions
                          and planning without accessing private personal
                          records.
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadgeBtn,
                          styles.statusBadgeConnected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeBtnText,
                            styles.statusTextConnected,
                          ]}
                        >
                          Included
                        </Text>
                      </View>
                    </View>

                    {/* 5 Read-Only Backend AI Context Permission Controls */}
                    {[
                      {
                        sectionLabel: null as string | null,
                        controls: AI_PERMISSION_CONTROLS.filter(
                          (ctrl) => ctrl.kind === 'read'
                        ),
                      },
                      {
                        sectionLabel: 'AI ACTION PERMISSIONS',
                        controls: AI_PERMISSION_CONTROLS.filter(
                          (ctrl) => ctrl.kind === 'write'
                        ),
                      },
                    ].map((group, groupIndex) => (
                      <React.Fragment key={group.sectionLabel || `group-${groupIndex}`}>
                        {group.sectionLabel ? (
                          <Text style={[styles.fieldLabel, { marginTop: 12 }]}>
                            {group.sectionLabel}
                          </Text>
                        ) : null}
                        {group.controls.map((ctrl) => {
                          const isEnabled = Boolean(aiPermissions[ctrl.field]);
                          const isFieldSaving =
                            isAiPermissionsSaving &&
                            savingPermissionField === ctrl.field;
                          const isDisabled =
                            isAiSettingsLoading || isAiPermissionsSaving;

                          return (
                            <View
                              key={ctrl.field}
                              style={[
                                styles.permissionCard,
                                isEnabled && styles.permissionCardEnabled,
                              ]}
                            >
                              <View style={styles.optionTextCol}>
                                <Text style={styles.optionTitle}>{ctrl.title}</Text>
                                <Text style={styles.optionSubtitle}>
                                  {ctrl.description}
                                </Text>
                                <Text style={styles.permissionStatusText}>
                                  {isFieldSaving
                                    ? 'Saving change...'
                                    : isEnabled
                                    ? ctrl.kind === 'write'
                                      ? 'Allowed with explicit confirmation'
                                      : 'Allowed for backend AI tools'
                                    : 'Blocked (fail-closed)'}
                                </Text>
                              </View>

                              <Pressable
                                onPress={() =>
                                  void handleToggleAiPermission(
                                    ctrl.field,
                                    !isEnabled
                                  )
                                }
                                disabled={isDisabled}
                                style={[
                                  styles.modalSwitchTrack,
                                  isEnabled
                                    ? styles.modalSwitchTrackActive
                                    : styles.modalSwitchTrackInactive,
                                  isDisabled && styles.disabledControl,
                                ]}
                                accessibilityRole="switch"
                                accessibilityState={{
                                  checked: isEnabled,
                                  disabled: isDisabled,
                                }}
                                accessibilityLabel={ctrl.title}
                                hitSlop={8}
                              >
                                <View
                                  style={[
                                    styles.modalSwitchThumb,
                                    isEnabled
                                      ? styles.modalSwitchThumbActive
                                      : styles.modalSwitchThumbInactive,
                                  ]}
                                />
                              </Pressable>
                            </View>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </View>
                </View>

                {/* Explicit IANA Timezone Preference */}
                <View style={styles.fieldGroup}>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.fieldLabel}>AI TIMEZONE PREFERENCE</Text>
                    {isAiPreferencesSaving ? (
                      <View style={styles.statusInlineRow}>
                        <ActivityIndicator size="small" color={Colors.primary} />
                        <Text style={styles.statusInlineText}>Saving...</Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.timezoneCard}>
                    <View style={styles.timezoneSummaryRow}>
                      <Clock size={16} color={Colors.primary} />
                      <View style={styles.optionTextCol}>
                        <Text style={styles.optionTitle}>
                          Saved Timezone: {savedTimezone}
                        </Text>
                        <Text style={styles.optionSubtitle}>
                          Used by backend Task and Calendar tools to interpret
                          &ldquo;today&rdquo;, &ldquo;tomorrow&rdquo;, and local
                          event times.
                        </Text>
                      </View>
                    </View>

                    {deviceTimezone ? (
                      <Pressable
                        onPress={() => void handleSaveTimezone(deviceTimezone)}
                        disabled={isAiSettingsLoading || isAiPreferencesSaving}
                        style={[
                          styles.exportActionBtn,
                          (isAiSettingsLoading || isAiPreferencesSaving) &&
                            styles.disabledControl,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Use device timezone ${deviceTimezone}`}
                      >
                        <Text style={styles.exportActionBtnText}>
                          Use device timezone ({deviceTimezone})
                        </Text>
                      </Pressable>
                    ) : (
                      <Text style={styles.optionSubtitle}>
                        Device timezone unavailable in this runtime. Enter a
                        valid IANA timezone below.
                      </Text>
                    )}

                    <View style={styles.timezoneInputRow}>
                      <TextInput
                        value={timezoneInput}
                        onChangeText={(text) => {
                          setTimezoneInput(text);
                          if (aiPrivacyLocalError) setAiPrivacyLocalError(null);
                        }}
                        placeholder="e.g., UTC or America/New_York"
                        placeholderTextColor={Colors.outline}
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={[styles.textInput, styles.timezoneTextInput]}
                        accessibilityLabel="IANA Timezone Input"
                      />
                      <Pressable
                        onPress={() => void handleSaveTimezone(timezoneInput)}
                        disabled={isAiSettingsLoading || isAiPreferencesSaving}
                        style={[
                          styles.timezoneSaveBtn,
                          (isAiSettingsLoading || isAiPreferencesSaving) &&
                            styles.disabledControl,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="Save Timezone"
                      >
                        <Text style={styles.primaryButtonText}>Save</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              </>
            )}

            {/* Confirmation-gated Clear Companion History */}
            <View style={styles.dangerZoneCard}>
              <Text style={styles.dangerZoneTitle}>
                Companion Conversation History
              </Text>
              <Text style={styles.dangerZoneDesc}>
                Clear all messages in your local AI Companion session.
              </Text>
              {!confirmClearChat ? (
                <Pressable
                  onPress={() => setConfirmClearChat(true)}
                  style={styles.dangerOutlineBtn}
                >
                  <Trash2 size={15} color={Colors.error} />
                  <Text style={styles.dangerOutlineBtnText}>
                    Clear Local Companion History
                  </Text>
                </Pressable>
              ) : (
                <View style={styles.inlineConfirmBtns}>
                  <Pressable
                    onPress={() => setConfirmClearChat(false)}
                    style={styles.inlineCancelBtn}
                  >
                    <Text style={styles.inlineCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      onClearCompanionHistory();
                      setConfirmClearChat(false);
                      onFeedbackBanner('Companion conversation history cleared');
                      onClose();
                    }}
                    style={styles.inlineDangerBtn}
                  >
                    <Text style={styles.inlineDangerText}>
                      Confirm Clear History
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>

            <Pressable onPress={onClose} style={styles.fullWidthPrimaryBtn}>
              <Text style={styles.primaryButtonText}>Close</Text>
            </Pressable>
          </View>
        );

      case 'export_backup':
        return (
          <View style={styles.sheetBody}>
            <Text style={styles.sheetDescription}>
              Generate a portable JSON snapshot of your current local LifeOS
              state ({tasksCount} tasks, {eventsCount} events, {billsCount}{' '}
              bills, {transactionsCount} transactions).
            </Text>

            <Pressable
              onPress={() => setShowJsonPreview(!showJsonPreview)}
              style={styles.exportActionBtn}
            >
              <CloudDownload size={17} color={Colors.primary} />
              <Text style={styles.exportActionBtnText}>
                {showJsonPreview
                  ? 'Hide Portable JSON Snapshot'
                  : 'Generate & Inspect JSON Snapshot'}
              </Text>
            </Pressable>

            {showJsonPreview && (
              <ScrollView style={styles.jsonCodeBox} nestedScrollEnabled>
                <Text style={styles.jsonCodeText}>
                  {onExportLifeDataJson()}
                </Text>
              </ScrollView>
            )}

            <View style={styles.dangerZoneCard}>
              <Text style={styles.dangerZoneTitle}>
                Reset Local Workspace Data
              </Text>
              <Text style={styles.dangerZoneDesc}>
                Restore all tasks, calendar events, bills, and profile
                preferences to their initial baseline state.
              </Text>
              {!confirmResetAll ? (
                <Pressable
                  onPress={() => setConfirmResetAll(true)}
                  style={styles.dangerOutlineBtn}
                >
                  <AlertTriangle size={15} color={Colors.error} />
                  <Text style={styles.dangerOutlineBtnText}>
                    Reset Local Data to Defaults
                  </Text>
                </Pressable>
              ) : (
                <View style={styles.inlineConfirmBtns}>
                  <Pressable
                    onPress={() => setConfirmResetAll(false)}
                    style={styles.inlineCancelBtn}
                  >
                    <Text style={styles.inlineCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      onResetProfileAndPreferences();
                      setConfirmResetAll(false);
                      onFeedbackBanner(
                        'Local workspace restored to default state'
                      );
                      onClose();
                    }}
                    style={styles.inlineDangerBtn}
                  >
                    <Text style={styles.inlineDangerText}>
                      Confirm Full Reset
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>

            <Pressable onPress={onClose} style={styles.fullWidthPrimaryBtn}>
              <Text style={styles.primaryButtonText}>Done</Text>
            </Pressable>
          </View>
        );

      case 'help_support':
        return (
          <View style={styles.sheetBody}>
            <Text style={styles.sheetDescription}>
              LifeOS Concierge provides immediate guidance for organising your
              schedule, tasks, and personal finances.
            </Text>

            <View style={styles.optionCard}>
              <View style={styles.optionTextCol}>
                <Text style={styles.optionTitle}>
                  Ask AI Assistant Companion
                </Text>
                <Text style={styles.optionSubtitle}>
                  Open the conversational companion to organise your week or
                  review upcoming bills.
                </Text>
              </View>
            </View>

            <Pressable
              onPress={() => {
                onClose();
                onOpenCopilot();
              }}
              style={styles.exportActionBtn}
            >
              <Sparkles size={17} color={Colors.primary} />
              <Text style={styles.exportActionBtnText}>
                Launch AI Companion Chat
              </Text>
            </Pressable>

            {onOpenHelpCentre && (
              <Pressable
                testID="profile-help-open-learning-centre-btn"
                onPress={() => {
                  onClose();
                  onOpenHelpCentre();
                }}
                style={[styles.exportActionBtn, { marginTop: 10 }]}
                accessibilityRole="button"
                accessibilityLabel="Open Interactive Learning Centre"
              >
                <Compass size={17} color={Colors.primary} />
                <Text style={styles.exportActionBtnText}>
                  Open Interactive Learning Centre
                </Text>
              </Pressable>
            )}

            {onReplayOnboarding && (
              <>
                <View style={[styles.optionCard, { marginTop: 12 }]}>
                  <View style={styles.optionTextCol}>
                    <Text style={styles.optionTitle}>
                      Product Tour & Onboarding
                    </Text>
                    <Text style={styles.optionSubtitle}>
                      Revisit the 5 guided screens introducing tasks, calendar,
                      financial overview, and the AI Copilot.
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => {
                    onClose();
                    onReplayOnboarding();
                  }}
                  style={styles.exportActionBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Replay Onboarding Tour"
                >
                  <Compass size={17} color={Colors.primary} />
                  <Text style={styles.exportActionBtnText}>
                    Replay Onboarding Tour
                  </Text>
                </Pressable>
              </>
            )}

            <View style={styles.honestyCallout}>
              <Shield size={16} color={Colors.primary} />
              <Text style={styles.honestyCalloutText}>
                Build: LifeOS v2.4.0 (Build 412) · Local-first React Native &
                Expo runtime. Live human concierge chat requires a future
                cloud support backend.
              </Text>
            </View>

            <Pressable onPress={onClose} style={styles.fullWidthPrimaryBtn}>
              <Text style={styles.primaryButtonText}>Close</Text>
            </Pressable>
          </View>
        );

      case 'sign_out':
        return (
          <View style={styles.sheetBody}>
            <View style={styles.honestyCallout}>
              <AlertTriangle size={16} color={onSignOut ? Colors.primary : Colors.error} />
              <Text style={styles.honestyCalloutText}>
                {onSignOut
                  ? 'You are about to sign out of your LifeOS account. Your locally stored workspace data remains saved on this device and will be restored when you sign back in.'
                  : 'Local Session Notice: Signing out resets your temporary local session and preferences back to their default state.'}
              </Text>
            </View>

            <Text style={styles.sheetDescription}>
              {onSignOut
                ? `Are you sure you want to sign out of ${firstName}'s LifeOS?`
                : `Are you sure you want to sign out of ${firstName}'s LifeOS and reset local session preferences?`}
            </Text>

            {!confirmSignOut ? (
              <View style={styles.actionFooterRow}>
                <Pressable onPress={onClose} style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Stay Signed In</Text>
                </Pressable>
                <Pressable
                  onPress={() => setConfirmSignOut(true)}
                  style={styles.dangerSolidButton}
                >
                  <LogOut size={16} color={Colors.onError} />
                  <Text style={styles.dangerSolidButtonText}>
                    Proceed to Sign Out
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.actionFooterRow}>
                <Pressable
                  onPress={() => setConfirmSignOut(false)}
                  style={styles.secondaryButton}
                >
                  <Text style={styles.secondaryButtonText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    if (onSignOut) {
                      onSignOut();
                    } else {
                      onResetProfileAndPreferences();
                    }
                    setConfirmSignOut(false);
                    onFeedbackBanner(
                      onSignOut
                        ? 'Signed out · Your data stays saved on this device'
                        : 'Signed out · Local session reset to default'
                    );
                    onClose();
                  }}
                  style={styles.dangerSolidButton}
                >
                  <Text style={styles.dangerSolidButtonText}>
                    {onSignOut ? 'Confirm Sign Out' : 'Confirm Sign Out & Reset'}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        );
    }
  };

  const modalTitles: Record<ProfileModalType, string> = {
    edit_profile: 'Edit Profile & Identity',
    routine_rhythm: 'Daily Routine & Rhythm',
    life_domains: 'Life Domains & Spheres',
    morning_briefing: 'Morning Audio & Card Briefing',
    companion_insights: 'Companion Proactive Insights',
    connected_accounts: 'Connected Accounts',
    local_ai_privacy: 'AI Data & Privacy',
    export_backup: 'Export Life Data & Backups',
    help_support: 'Help & Concierge Support',
    sign_out: `Sign Out of ${firstName}'s LifeOS`,
  };

  const sheetInner = (
    <>
      <View style={styles.dragHandleWrap}>
        <View style={styles.dragHandle} />
      </View>

      {/* Header */}
      <View style={styles.sheetHeader}>
        <Text style={styles.sheetTitle}>{modalTitles[activeModal]}</Text>
        <Pressable
          onPress={onClose}
          style={styles.closeIconBtn}
          accessibilityRole="button"
          accessibilityLabel="Close modal"
          hitSlop={8}
        >
          <X size={18} color={colors.textSecondary} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.sheetScrollView}
        contentContainerStyle={styles.sheetScroll}
      >
        {renderModalContent()}
      </ScrollView>
    </>
  );

  return (
    <Modal
      visible={Boolean(activeModal)}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropDismiss} onPress={onClose} />
        {HAS_ANIMATED && sheetY.current && !prefersReducedMotion ? (
          <Animated.View
            style={[
              styles.sheetContainer,
              { transform: [{ translateY: sheetY.current }] },
            ]}
          >
            {sheetInner}
          </Animated.View>
        ) : (
          <View style={styles.sheetContainer}>{sheetInner}</View>
        )}
      </View>
    </Modal>
  );
};

function createStyles(
  colors: ThemeColors,
  fonts: { regular: string; medium: string; semiBold: string; bold: string },
  radii: { pill: number; md: number; lg: number },
  isDark: boolean
) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlayBackdrop,
      justifyContent: 'flex-end',
    },
    backdropDismiss: {
      flex: 1,
    },
    sheetContainer: {
      backgroundColor: colors.surfacePrimary,
      borderTopLeftRadius: 30,
      borderTopRightRadius: 30,
      borderTopWidth: 1,
      borderColor: colors.borderSubtle,
      paddingHorizontal: 22,
      paddingTop: 10,
      paddingBottom: 32,
      minHeight: '52%',
      maxHeight: '92%',
    },
    dragHandleWrap: {
      alignItems: 'center',
      paddingBottom: 12,
    },
    dragHandle: {
      width: 38,
      height: 4.5,
      borderRadius: 2.25,
      backgroundColor: colors.borderActive,
    },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 18,
      gap: 12,
    },
    sheetTitle: {
      fontFamily: fonts.bold,
      fontSize: 19,
      lineHeight: 24,
      letterSpacing: -0.4,
      color: colors.textPrimary,
      flex: 1,
    },
    closeIconBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sheetScrollView: {
      flexGrow: 1,
      flexShrink: 1,
    },
    sheetScroll: {
      paddingTop: 4,
      paddingBottom: 24,
    },
    sheetBody: {
      gap: 18,
      paddingVertical: 2,
    },
    sheetDescription: {
      fontFamily: fonts.regular,
      fontSize: 14,
      lineHeight: 21,
      color: colors.textSecondary,
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 13,
      borderRadius: 16,
      backgroundColor: colors.dangerTint,
      borderWidth: 1,
      borderColor: colors.danger,
    },
    errorBannerText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.danger,
      flex: 1,
    },
    successBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 13,
      borderRadius: 16,
      backgroundColor: colors.successTint,
      borderWidth: 1,
      borderColor: colors.success,
    },
    successBannerText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.success,
      flex: 1,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    statusInlineRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    statusInlineText: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      color: colors.accentBlue,
    },
    permissionCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: 15,
      borderRadius: 18,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      gap: 12,
    },
    permissionCardEnabled: {
      borderColor: colors.borderActive,
      backgroundColor: colors.surfaceSecondary,
    },
    permissionStatusText: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      lineHeight: 15,
      color: colors.accentBlue,
      marginTop: 4,
    },
    modalSwitchTrack: {
      width: 46,
      height: 26,
      borderRadius: 13,
      padding: 2.5,
      justifyContent: 'center',
    },
    modalSwitchTrackActive: {
      backgroundColor: colors.success,
    },
    modalSwitchTrackInactive: {
      backgroundColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)',
    },
    modalSwitchThumb: {
      width: 21,
      height: 21,
      borderRadius: 10.5,
      backgroundColor: '#FFFFFF',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.18,
      shadowRadius: 2,
      elevation: 2,
    },
    modalSwitchThumbActive: {
      alignSelf: 'flex-end',
    },
    modalSwitchThumbInactive: {
      alignSelf: 'flex-start',
    },
    disabledControl: {
      opacity: 0.55,
    },
    timezoneCard: {
      padding: 16,
      borderRadius: 18,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      gap: 12,
    },
    timezoneSummaryRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
    },
    timezoneInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    timezoneTextInput: {
      flex: 1,
      backgroundColor: colors.surfacePrimary,
    },
    timezoneSaveBtn: {
      paddingHorizontal: 18,
      paddingVertical: 13,
      borderRadius: radii.pill,
      backgroundColor: colors.accentCyan,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fieldGroup: {
      gap: 9,
    },
    fieldLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      letterSpacing: 0.8,
      color: colors.textMuted,
      textTransform: 'uppercase',
    },
    textInput: {
      backgroundColor: colors.surfaceSecondary,
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 13,
      fontFamily: fonts.medium,
      fontSize: 14.5,
      color: colors.textPrimary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    chipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    choiceChip: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    choiceChipSelected: {
      backgroundColor: colors.accentCyan,
      borderColor: colors.accentCyan,
    },
    choiceChipText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.textSecondary,
    },
    choiceChipTextSelected: {
      fontFamily: fonts.semiBold,
      color: colors.onAccentCyan,
    },
    listStack: {
      gap: 11,
    },
    optionCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: 15,
      borderRadius: 18,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    optionCardSelected: {
      borderColor: colors.accentCyan,
      backgroundColor: colors.surfacePrimary,
    },
    optionTextCol: {
      flex: 1,
      paddingRight: 10,
    },
    optionTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      lineHeight: 19,
      color: colors.textPrimary,
    },
    optionSubtitle: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 17,
      color: colors.textSecondary,
      marginTop: 2,
    },
    checkCircle: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: colors.borderActive,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkCircleActive: {
      backgroundColor: colors.accentCyan,
      borderColor: colors.accentCyan,
    },
    honestyCallout: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 11,
      padding: 15,
      borderRadius: 18,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    honestyCalloutText: {
      flex: 1,
      fontFamily: fonts.regular,
      fontSize: 13,
      lineHeight: 19,
      color: colors.textSecondary,
    },
    integrationItemCard: {
      padding: 15,
      borderRadius: 18,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      gap: 12,
    },
    integrationTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    statusBadgeBtn: {
      paddingHorizontal: 11,
      paddingVertical: 5,
      borderRadius: radii.pill,
    },
    statusBadgeConnected: {
      backgroundColor: colors.successTint,
    },
    statusBadgeDisconnected: {
      backgroundColor: colors.surfacePrimary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    statusBadgeBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
    },
    statusTextConnected: {
      color: colors.success,
    },
    statusTextDisconnected: {
      color: colors.textSecondary,
    },
    inlineConfirmationBox: {
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.borderSubtle,
      gap: 8,
    },
    inlineConfirmText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.danger,
    },
    inlineConfirmBtns: {
      flexDirection: 'row',
      gap: 8,
    },
    inlineCancelBtn: {
      flex: 1,
      paddingVertical: 9,
      borderRadius: radii.pill,
      backgroundColor: colors.surfacePrimary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      alignItems: 'center',
    },
    inlineCancelText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: colors.textPrimary,
    },
    inlineDangerBtn: {
      flex: 1,
      paddingVertical: 9,
      borderRadius: radii.pill,
      backgroundColor: colors.danger,
      alignItems: 'center',
    },
    inlineDangerText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: '#FFFFFF',
    },
    dangerZoneCard: {
      padding: 15,
      borderRadius: 18,
      backgroundColor: colors.dangerTint,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(248,113,113,0.28)' : 'rgba(220,38,38,0.18)',
      gap: 10,
    },
    dangerZoneTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: colors.danger,
    },
    dangerZoneDesc: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 17,
      color: colors.textSecondary,
    },
    dangerOutlineBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      borderRadius: radii.pill,
      backgroundColor: colors.surfacePrimary,
      borderWidth: 1,
      borderColor: colors.danger,
    },
    dangerOutlineBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: colors.danger,
    },
    exportActionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 13,
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    exportActionBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: colors.textPrimary,
    },
    jsonCodeBox: {
      maxHeight: 150,
      backgroundColor: isDark ? '#0E0F12' : '#15171B',
      borderRadius: 16,
      padding: 13,
    },
    jsonCodeText: {
      fontFamily: fonts.regular,
      fontSize: 11,
      lineHeight: 15,
      color: '#D1D5DB',
    },
    actionFooterRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 8,
    },
    secondaryButton: {
      flex: 1,
      paddingVertical: 13,
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryButtonText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.textPrimary,
    },
    primaryButton: {
      flex: 1,
      paddingVertical: 13,
      borderRadius: radii.pill,
      backgroundColor: colors.accentCyan,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fullWidthPrimaryBtn: {
      width: '100%',
      paddingVertical: 14,
      borderRadius: radii.pill,
      backgroundColor: colors.accentCyan,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 4,
    },
    primaryButtonText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.onAccentCyan,
    },
    dangerSolidButton: {
      flex: 1,
      flexDirection: 'row',
      gap: 6,
      paddingVertical: 13,
      borderRadius: radii.pill,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dangerSolidButtonText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: '#FFFFFF',
    },
  });
}
