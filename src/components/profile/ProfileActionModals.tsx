import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  TextInput,
  ScrollView,
  StyleSheet,
} from 'react-native';
import {
  X,
  Check,
  AlertTriangle,
  Shield,
  Sparkles,
  CloudDownload,
  LogOut,
  Trash2,
} from 'lucide-react-native';
import { Colors, Fonts, BorderRadius } from '../../constants/theme';
import {
  UserProfile,
  LifeDomain,
  CompanionInsightFrequency,
  LocalAiPrivacyMode,
} from '../../types';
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
  onExportLifeDataJson: () => string;
  onOpenCopilot: () => void;
  onFeedbackBanner: (message: string) => void;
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
  onExportLifeDataJson,
  onOpenCopilot,
  onFeedbackBanner,
}) => {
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

  useEffect(() => {
    if (activeModal === 'edit_profile') {
      setNameInput(user.name);
      setEmailInput(user.email);
      setTierInput(user.tier);
      setMindScoreInput(user.mindScoreLabel);
      setValidationError(null);
    }
    setConfirmClearChat(false);
    setConfirmResetAll(false);
    setConfirmSignOut(false);
    setPendingDisconnectId(null);
    setShowJsonPreview(false);
  }, [activeModal, user]);

  if (!activeModal) return null;

  const firstName = user.name.split(' ')[0] || 'Alex';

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
            <View style={styles.honestyCallout}>
              <Shield size={16} color={Colors.primary} />
              <Text style={styles.honestyCalloutText}>
                Privacy Transparency: LifeOS runs deterministically on your
                device. Profile preferences are stored locally in AsyncStorage;
                no personal tasks, calendar events, or financial records are
                transmitted to external AI servers.
              </Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>LOCAL AI CONTEXT MODE</Text>
              <View style={styles.listStack}>
                {(
                  [
                    {
                      mode: 'On-device processing prioritised',
                      desc: 'Retains local session context across Tasks, Calendar & Finance.',
                    },
                    {
                      mode: 'Strict ephemeral context',
                      desc: 'Minimizes retained conversation context between assistant queries.',
                    },
                  ] as { mode: LocalAiPrivacyMode; desc: string }[]
                ).map((item) => {
                  const selected = user.localAiPrivacyMode === item.mode;
                  return (
                    <Pressable
                      key={item.mode}
                      onPress={() => {
                        onUpdateProfile({ localAiPrivacyMode: item.mode });
                        onFeedbackBanner(`AI privacy mode: ${item.mode}`);
                      }}
                      style={[
                        styles.optionCard,
                        selected && styles.optionCardSelected,
                      ]}
                    >
                      <View style={styles.optionTextCol}>
                        <Text style={styles.optionTitle}>{item.mode}</Text>
                        <Text style={styles.optionSubtitle}>{item.desc}</Text>
                      </View>
                      <View
                        style={[
                          styles.checkCircle,
                          selected && styles.checkCircleActive,
                        ]}
                      >
                        {selected && (
                          <Check
                            size={14}
                            color={Colors.onPrimary}
                            strokeWidth={2.5}
                          />
                        )}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>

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
              <AlertTriangle size={16} color={Colors.error} />
              <Text style={styles.honestyCalloutText}>
                Local Session Notice: LifeOS is currently running in local-first
                mode without a remote authentication server. Signing out resets
                your current local session and preferences back to their default
                state.
              </Text>
            </View>

            <Text style={styles.sheetDescription}>
              Are you sure you want to sign out of {firstName}&apos;s LifeOS
              and reset local session preferences?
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
                    onResetProfileAndPreferences();
                    setConfirmSignOut(false);
                    onFeedbackBanner(
                      `Signed out · Local session reset to default`
                    );
                    onClose();
                  }}
                  style={styles.dangerSolidButton}
                >
                  <Text style={styles.dangerSolidButtonText}>
                    Confirm Sign Out & Reset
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
    local_ai_privacy: 'Local AI Data & Privacy',
    export_backup: 'Export Life Data & Backups',
    help_support: 'Help & Concierge Support',
    sign_out: `Sign Out of ${firstName}'s LifeOS`,
  };

  return (
    <Modal
      visible={Boolean(activeModal)}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropDismiss} onPress={onClose} />
        <View style={styles.sheetContainer}>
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
              <X size={19} color={Colors.onSurfaceVariant} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sheetScroll}
          >
            {renderModalContent()}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(24, 28, 35, 0.42)',
    justifyContent: 'flex-end',
  },
  backdropDismiss: {
    flex: 1,
  },
  sheetContainer: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
    maxHeight: '86%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 18,
    lineHeight: 24,
    color: Colors.onSurface,
  },
  closeIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    paddingBottom: 8,
  },
  sheetBody: {
    gap: 16,
  },
  sheetDescription: {
    fontFamily: Fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: Colors.secondary,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: Colors.errorContainer,
  },
  errorBannerText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: Colors.error,
    flex: 1,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  textInput: {
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontFamily: Fonts.medium,
    fontSize: 14,
    color: Colors.onSurface,
    borderWidth: 1,
    borderColor: Colors.surfaceContainerHighest,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  choiceChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: Colors.surfaceContainerHighest,
  },
  choiceChipSelected: {
    backgroundColor: Colors.secondaryContainer,
    borderColor: Colors.primary,
  },
  choiceChipText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: Colors.onSurfaceVariant,
  },
  choiceChipTextSelected: {
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  listStack: {
    gap: 10,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  optionCardSelected: {
    borderColor: Colors.primary,
    backgroundColor: '#EEF6F2',
  },
  optionTextCol: {
    flex: 1,
    paddingRight: 10,
  },
  optionTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    lineHeight: 19,
    color: Colors.onSurface,
  },
  optionSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
    marginTop: 2,
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.outlineVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  honestyCallout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: Colors.surfaceContainerHighest,
  },
  honestyCalloutText: {
    flex: 1,
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.onSurfaceVariant,
  },
  integrationItemCard: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: Colors.surfaceContainerLow,
    gap: 10,
  },
  integrationTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusBadgeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  statusBadgeConnected: {
    backgroundColor: Colors.secondaryContainer,
  },
  statusBadgeDisconnected: {
    backgroundColor: Colors.surfaceContainerHighest,
  },
  statusBadgeBtnText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
  },
  statusTextConnected: {
    color: Colors.onSecondaryContainer,
  },
  statusTextDisconnected: {
    color: Colors.secondary,
  },
  inlineConfirmationBox: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceContainerHighest,
    gap: 8,
  },
  inlineConfirmText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: Colors.error,
  },
  inlineConfirmBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  inlineCancelBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.surfaceContainerHighest,
    alignItems: 'center',
  },
  inlineCancelText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: Colors.onSurface,
  },
  inlineDangerBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.error,
    alignItems: 'center',
  },
  inlineDangerText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: Colors.onError,
  },
  dangerZoneCard: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#FFF8F7',
    borderWidth: 1,
    borderColor: Colors.errorContainer,
    gap: 8,
  },
  dangerZoneTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: Colors.error,
  },
  dangerZoneDesc: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  dangerOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: Colors.errorContainer,
  },
  dangerOutlineBtnText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: Colors.error,
  },
  exportActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.secondaryContainer,
  },
  exportActionBtnText: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: Colors.primary,
  },
  jsonCodeBox: {
    maxHeight: 150,
    backgroundColor: '#181C23',
    borderRadius: 12,
    padding: 12,
  },
  jsonCodeText: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    lineHeight: 15,
    color: '#D5E7DC',
  },
  actionFooterRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  secondaryButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    color: Colors.onSurfaceVariant,
  },
  primaryButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullWidthPrimaryBtn: {
    width: '100%',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryButtonText: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    color: Colors.onPrimary,
  },
  dangerSolidButton: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerSolidButtonText: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: Colors.onError,
  },
});
