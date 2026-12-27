import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ListChecks,
  X,
} from 'lucide-react-native';
import { BorderRadius, Colors, Fonts as FontFamily, Spacing } from '../../constants/theme';
import {
  AITaskComposerEditableFields,
  AITaskComposerState,
  TASK_COMPOSER_DOMAINS,
  TASK_COMPOSER_MAX_CATEGORY_LENGTH,
  TASK_COMPOSER_MAX_DESCRIPTION_LENGTH,
  TASK_COMPOSER_MAX_PROJECT_TAG_LENGTH,
  TASK_COMPOSER_MAX_TITLE_LENGTH,
  TASK_COMPOSER_PRIORITIES,
  TASK_COMPOSER_RITUAL_TIMES,
  TASK_COMPOSER_SCHEDULE_BUCKETS,
  TaskComposerDomain,
  TaskComposerPriority,
  TaskComposerRitualTime,
  TaskComposerScheduleBucket,
  getLocalOffsetDateIso,
  normalizeTaskComposerTimeSlot,
  validateTaskComposerDraft,
} from '../../utils/aiTaskComposer';

export interface AITaskComposerCardProps {
  messageId: string;
  composer: AITaskComposerState;
  isBusy?: boolean;
  onUpdateDraft?: (
    messageId: string,
    draftId: string,
    updates: Partial<AITaskComposerEditableFields>
  ) => void;
  onSubmitDraft?: (messageId: string, draftId: string) => void;
  onCancelDraft?: (messageId: string, draftId: string) => void;
  /** Transparent layout for the Liquid Glass pop-up (no opaque card chrome). */
  glass?: boolean;
  /** Hide inline actions when the host renders a pinned footer. */
  hideActions?: boolean;
}

const PRIORITY_LABELS: Readonly<Record<TaskComposerPriority, string>> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

const DOMAIN_LABELS: Readonly<Record<TaskComposerDomain, string>> = {
  work: 'Work',
  personal: 'Personal',
  health: 'Health',
  finance: 'Finance',
  growth: 'Growth',
};

const RITUAL_LABELS: Readonly<Record<TaskComposerRitualTime, string>> = {
  anytime: 'Anytime',
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
};

const BUCKET_LABELS: Readonly<Record<TaskComposerScheduleBucket, string>> = {
  today: 'Today',
  upcoming: 'Upcoming',
  someday: 'Someday',
};

export const AITaskComposerCard: React.FC<AITaskComposerCardProps> = ({
  messageId,
  composer,
  isBusy = false,
  onUpdateDraft,
  onSubmitDraft,
  onCancelDraft,
  glass = false,
  hideActions = false,
}) => {
  const [showMore, setShowMore] = useState(false);
  if (composer.status === 'cancelled') {
    return (
      <View
        style={styles.dismissedContainer}
        testID={`task-composer-cancelled-${composer.draftId}`}
      >
        <X size={13} color={Colors.outline} strokeWidth={2.2} />
        <Text style={styles.dismissedText}>
          {composer.dismissReason === 'superseded'
            ? 'Draft updated in newer message below'
            : 'Task draft cancelled'}
        </Text>
      </View>
    );
  }

  if (composer.status === 'submitted') {
    return (
      <View
        style={styles.submittedBanner}
        testID={`task-composer-submitted-${composer.draftId}`}
      >
        <View style={styles.submittedHeaderRow}>
          <CheckCircle2 size={15} color={Colors.primary} strokeWidth={2.2} />
          <Text style={styles.submittedTitle}>Submitted for confirmation</Text>
        </View>
        <Text style={styles.submittedSubtitle}>
          Review the pending task proposal below and tap Confirm Task to save it.
        </Text>
      </View>
    );
  }

  const isSubmitting = composer.status === 'submitting';
  const interactionLocked = isSubmitting || isBusy;
  const validation = validateTaskComposerDraft(composer);
  const canSubmit = validation.valid && !interactionLocked;

  const updateField = (updates: Partial<AITaskComposerEditableFields>) => {
    if (interactionLocked) return;
    onUpdateDraft?.(messageId, composer.draftId, updates);
  };

  const handleTimeBlur = () => {
    if (interactionLocked) return;
    const normalized = normalizeTaskComposerTimeSlot(composer.timeSlot);
    if (normalized !== null && normalized !== composer.timeSlot) {
      updateField({ timeSlot: normalized });
    }
  };

  const todayIso = getLocalOffsetDateIso(0);
  const tomorrowIso = getLocalOffsetDateIso(1);
  const trimmedDue = composer.dueDate.trim();
  const displayError = composer.errorMessage || validation.errors.payload || null;

  return (
    <View
      style={[styles.card, glass ? styles.cardGlass : null]}
      testID={`task-composer-card-${composer.draftId}`}
    >
      {/* Header */}
      {glass ? null : (<><View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <View style={styles.iconCircle}>
            <ListChecks size={15} color={Colors.primary} strokeWidth={2.2} />
          </View>
          <Text style={styles.headerTitle}>Create a task</Text>
        </View>
        <View style={styles.draftBadge}>
          <Text style={styles.draftBadgeText}>Editable draft</Text>
        </View>
      </View>

      <Text style={styles.supportingText}>
        Review and edit any details below, or ask Copilot to refine them before submitting.
      </Text></>)}

      {/* 1. Task Title (required) */}
      <View style={styles.fieldGroup}>
        <View style={styles.labelRow}>
          <Text style={styles.fieldLabel}>Title *</Text>
          <Text style={styles.charCount}>
            {composer.title.trim().length}/{TASK_COMPOSER_MAX_TITLE_LENGTH}
          </Text>
        </View>
        <TextInput
          value={composer.title}
          onChangeText={(text) => updateField({ title: text })}
          editable={!interactionLocked}
          maxLength={TASK_COMPOSER_MAX_TITLE_LENGTH}
          placeholder="What task would you like to create?"
          placeholderTextColor={Colors.outline}
          style={[
            styles.textInput,
            validation.errors.title ? styles.textInputError : null,
          ]}
          testID={`task-composer-title-${composer.draftId}`}
          accessibilityLabel="Task title"
        />
        {validation.errors.title ? (
          <Text
            style={styles.fieldErrorText}
            testID={`task-composer-title-error-${composer.draftId}`}
          >
            {validation.errors.title}
          </Text>
        ) : null}
      </View>

      {/* 2. Description (optional) */}
      <View style={styles.fieldGroup}>
        <View style={styles.labelRow}>
          <Text style={styles.fieldLabel}>Description</Text>
          <Text style={styles.charCount}>
            {composer.description.trim().length}/{TASK_COMPOSER_MAX_DESCRIPTION_LENGTH}
          </Text>
        </View>
        <TextInput
          value={composer.description}
          onChangeText={(text) => updateField({ description: text })}
          editable={!interactionLocked}
          maxLength={TASK_COMPOSER_MAX_DESCRIPTION_LENGTH}
          placeholder="Optional notes or details"
          placeholderTextColor={Colors.outline}
          style={[
            styles.textInput,
            validation.errors.description ? styles.textInputError : null,
          ]}
          testID={`task-composer-description-${composer.draftId}`}
          accessibilityLabel="Task description"
        />
        {validation.errors.description ? (
          <Text style={styles.fieldErrorText}>{validation.errors.description}</Text>
        ) : null}
      </View>

      {/* 3 & 4. Date & Time (strictly independent) */}
      <View style={styles.splitRow}>
        <View style={[styles.fieldGroup, styles.splitCol]}>
          <View style={styles.inlineIconLabel}>
            <Calendar size={12} color={Colors.onSurfaceVariant} strokeWidth={2} />
            <Text style={styles.fieldLabel}>Date</Text>
          </View>
          <TextInput
            value={composer.dueDate}
            onChangeText={(text) => updateField({ dueDate: text })}
            editable={!interactionLocked}
            maxLength={10}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={Colors.outline}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.textInput,
              validation.errors.dueDate ? styles.textInputError : null,
            ]}
            testID={`task-composer-date-${composer.draftId}`}
            accessibilityLabel="Task due date"
          />
          <View style={styles.quickChipRow}>
            <Pressable
              disabled={interactionLocked}
              onPress={() => updateField({ dueDate: todayIso })}
              style={[
                styles.quickChip,
                trimmedDue === todayIso ? styles.quickChipSelected : null,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Set date to Today"
            >
              <Text
                style={[
                  styles.quickChipText,
                  trimmedDue === todayIso ? styles.quickChipTextSelected : null,
                ]}
              >
                Today
              </Text>
            </Pressable>
            <Pressable
              disabled={interactionLocked}
              onPress={() => updateField({ dueDate: tomorrowIso })}
              style={[
                styles.quickChip,
                trimmedDue === tomorrowIso ? styles.quickChipSelected : null,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Set date to Tomorrow"
            >
              <Text
                style={[
                  styles.quickChipText,
                  trimmedDue === tomorrowIso ? styles.quickChipTextSelected : null,
                ]}
              >
                Tomorrow
              </Text>
            </Pressable>
            {trimmedDue.length > 0 ? (
              <Pressable
                disabled={interactionLocked}
                onPress={() => updateField({ dueDate: '' })}
                style={styles.quickChip}
                accessibilityRole="button"
                accessibilityLabel="Clear date"
              >
                <Text style={styles.quickChipText}>Clear</Text>
              </Pressable>
            ) : null}
          </View>
          {validation.errors.dueDate ? (
            <Text style={styles.fieldErrorText}>{validation.errors.dueDate}</Text>
          ) : null}
        </View>

        <View style={[styles.fieldGroup, styles.splitCol]}>
          <View style={styles.inlineIconLabel}>
            <Clock size={12} color={Colors.onSurfaceVariant} strokeWidth={2} />
            <Text style={styles.fieldLabel}>Time (24h)</Text>
          </View>
          <TextInput
            value={composer.timeSlot}
            onChangeText={(text) => updateField({ timeSlot: text })}
            onBlur={handleTimeBlur}
            editable={!interactionLocked}
            maxLength={20}
            placeholder="HH:MM or 10:00 AM"
            placeholderTextColor={Colors.outline}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.textInput,
              validation.errors.timeSlot ? styles.textInputError : null,
            ]}
            testID={`task-composer-time-${composer.draftId}`}
            accessibilityLabel="Task time slot"
          />
          {composer.timeSlot.trim().length > 0 ? (
            <View style={styles.quickChipRow}>
              <Pressable
                disabled={interactionLocked}
                onPress={() => updateField({ timeSlot: '' })}
                style={styles.quickChip}
                accessibilityRole="button"
                accessibilityLabel="Clear time"
              >
                <Text style={styles.quickChipText}>Clear time</Text>
              </Pressable>
            </View>
          ) : null}
          {validation.errors.timeSlot ? (
            <Text style={styles.fieldErrorText}>{validation.errors.timeSlot}</Text>
          ) : null}
        </View>
      </View>

      {/* 5. Priority */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>Priority</Text>
        <View style={styles.pillRow}>
          {TASK_COMPOSER_PRIORITIES.map((priorityKey) => {
            const selected = composer.priority === priorityKey;
            const isUrgentSelected = selected && priorityKey === 'urgent';
            return (
              <Pressable
                key={priorityKey}
                disabled={interactionLocked}
                onPress={() => updateField({ priority: priorityKey })}
                style={[
                  styles.optionPill,
                  selected ? styles.optionPillSelected : null,
                  isUrgentSelected ? styles.optionPillUrgent : null,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Priority ${PRIORITY_LABELS[priorityKey]}`}
                testID={`task-composer-priority-${priorityKey}-${composer.draftId}`}
              >
                <Text
                  style={[
                    styles.optionPillText,
                    selected ? styles.optionPillTextSelected : null,
                    isUrgentSelected ? styles.optionPillUrgentText : null,
                  ]}
                >
                  {PRIORITY_LABELS[priorityKey]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* More options (Schedule, Ritual, Domain, Category, Project) */}
      {glass ? (
        <Pressable
          testID={`task-composer-more-${composer.draftId}`}
          onPress={() => setShowMore((v) => !v)}
          accessibilityRole="button"
          style={styles.moreToggle}
        >
          <Text style={styles.moreToggleText}>{showMore ? 'Fewer options' : 'More options'}</Text>
          {showMore ? <ChevronUp size={14} color={Colors.primary} strokeWidth={2.4} /> : <ChevronDown size={14} color={Colors.primary} strokeWidth={2.4} />}
        </Pressable>
      ) : null}
      {!glass || showMore ? (
        <>
      {/* 6. Schedule bucket */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>When</Text>
        <View style={styles.pillRow}>
          {TASK_COMPOSER_SCHEDULE_BUCKETS.map((bucketKey) => {
            const selected = composer.scheduleBucket === bucketKey;
            return (
              <Pressable
                key={bucketKey}
                disabled={interactionLocked}
                onPress={() => updateField({ scheduleBucket: bucketKey })}
                style={[
                  styles.optionPill,
                  selected ? styles.optionPillSelected : null,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Schedule ${BUCKET_LABELS[bucketKey]}`}
                testID={`task-composer-bucket-${bucketKey}-${composer.draftId}`}
              >
                <Text
                  style={[
                    styles.optionPillText,
                    selected ? styles.optionPillTextSelected : null,
                  ]}
                >
                  {BUCKET_LABELS[bucketKey]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* 7. Ritual time */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>Time of Day</Text>
        <View style={styles.pillRow}>
          {TASK_COMPOSER_RITUAL_TIMES.map((ritualKey) => {
            const selected = composer.ritualTime === ritualKey;
            return (
              <Pressable
                key={ritualKey}
                disabled={interactionLocked}
                onPress={() => updateField({ ritualTime: ritualKey })}
                style={[
                  styles.optionPill,
                  selected ? styles.optionPillSelected : null,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Ritual time ${RITUAL_LABELS[ritualKey]}`}
                testID={`task-composer-ritual-${ritualKey}-${composer.draftId}`}
              >
                <Text
                  style={[
                    styles.optionPillText,
                    selected ? styles.optionPillTextSelected : null,
                  ]}
                >
                  {RITUAL_LABELS[ritualKey]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* 8. Domain */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>Area</Text>
        <View style={styles.pillRow}>
          {TASK_COMPOSER_DOMAINS.map((domainKey) => {
            const selected = composer.domain === domainKey;
            return (
              <Pressable
                key={domainKey}
                disabled={interactionLocked}
                onPress={() => updateField({ domain: domainKey })}
                style={[
                  styles.optionPill,
                  selected ? styles.optionPillSelected : null,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Domain ${DOMAIN_LABELS[domainKey]}`}
                testID={`task-composer-domain-${domainKey}-${composer.draftId}`}
              >
                <Text
                  style={[
                    styles.optionPillText,
                    selected ? styles.optionPillTextSelected : null,
                  ]}
                >
                  {DOMAIN_LABELS[domainKey]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* 9 & 10. Category & Project Tag */}
      <View style={styles.splitRow}>
        <View style={[styles.fieldGroup, styles.splitCol]}>
          <Text style={styles.fieldLabel}>Category</Text>
          <TextInput
            value={composer.category}
            onChangeText={(text) => updateField({ category: text })}
            editable={!interactionLocked}
            maxLength={TASK_COMPOSER_MAX_CATEGORY_LENGTH}
            placeholder="General"
            placeholderTextColor={Colors.outline}
            style={[
              styles.textInput,
              validation.errors.category ? styles.textInputError : null,
            ]}
            testID={`task-composer-category-${composer.draftId}`}
            accessibilityLabel="Task category"
          />
          {validation.errors.category ? (
            <Text style={styles.fieldErrorText}>{validation.errors.category}</Text>
          ) : null}
        </View>

        <View style={[styles.fieldGroup, styles.splitCol]}>
          <Text style={styles.fieldLabel}>Project tag</Text>
          <TextInput
            value={composer.projectTag}
            onChangeText={(text) => updateField({ projectTag: text })}
            editable={!interactionLocked}
            maxLength={TASK_COMPOSER_MAX_PROJECT_TAG_LENGTH}
            placeholder="General"
            placeholderTextColor={Colors.outline}
            style={[
              styles.textInput,
              validation.errors.projectTag ? styles.textInputError : null,
            ]}
            testID={`task-composer-project-${composer.draftId}`}
            accessibilityLabel="Task project tag"
          />
          {validation.errors.projectTag ? (
            <Text style={styles.fieldErrorText}>{validation.errors.projectTag}</Text>
          ) : null}
        </View>
      </View>
        </>
      ) : null}


      {/* Server or payload error */}
      {displayError ? (
        <View
          style={styles.errorBanner}
          testID={`task-composer-error-${composer.draftId}`}
        >
          <AlertCircle size={14} color={Colors.error} strokeWidth={2.2} />
          <Text style={styles.errorBannerText}>{displayError}</Text>
        </View>
      ) : null}

      {hideActions ? null : (
      <View style={styles.actionsRow}>
        <Pressable
          onPress={() => onSubmitDraft?.(messageId, composer.draftId)}
          disabled={!canSubmit}
          style={({ pressed }) => [
            styles.primaryBtn,
            !canSubmit ? styles.primaryBtnDisabled : null,
            pressed && canSubmit ? styles.pressed : null,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Review Task"
          accessibilityState={{ disabled: !canSubmit, busy: isSubmitting }}
          testID={`task-composer-submit-${composer.draftId}`}
          hitSlop={6}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : null}
          <Text style={styles.primaryBtnText}>
            {isSubmitting ? 'Submitting...' : 'Review Task'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => onCancelDraft?.(messageId, composer.draftId)}
          disabled={interactionLocked}
          style={({ pressed }) => [
            styles.secondaryBtn,
            interactionLocked ? styles.secondaryBtnDisabled : null,
            pressed && !interactionLocked ? styles.pressed : null,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Cancel task draft"
          testID={`task-composer-cancel-${composer.draftId}`}
          hitSlop={6}
        >
          <Text style={styles.secondaryBtnText}>Cancel</Text>
        </Pressable>
      </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  cardGlass: {
    marginTop: 0,
    backgroundColor: 'transparent',
    borderWidth: 0,
    padding: 4,
  },
  moreToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingVertical: 4,
  },
  moreToggleText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    color: Colors.primary,
  },
  card: {
    marginTop: 14,
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 246, 0.2)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(59, 130, 246, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  draftBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondaryContainer,
  },
  draftBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
  },
  supportingText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.onSurfaceVariant,
  },
  fieldGroup: {
    gap: 5,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  inlineIconLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  fieldLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: Colors.onSurfaceVariant,
  },
  charCount: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    lineHeight: 14,
    color: Colors.outline,
  },
  textInput: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: FontFamily.regular,
    fontSize: 14,
    lineHeight: 19,
    color: Colors.onSurface,
  },
  textInputError: {
    borderColor: Colors.error,
  },
  fieldErrorText: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    lineHeight: 15,
    color: Colors.error,
  },
  splitRow: {
    flexDirection: 'row',
    gap: 10,
  },
  splitCol: {
    flex: 1,
  },
  quickChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  quickChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerHighest,
  },
  quickChipSelected: {
    backgroundColor: Colors.primaryFixed,
  },
  quickChipText: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  quickChipTextSelected: {
    color: Colors.onSecondaryContainer,
    fontFamily: FontFamily.semiBold,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  optionPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  optionPillSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  optionPillUrgent: {
    backgroundColor: Colors.error,
    borderColor: Colors.error,
  },
  optionPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  optionPillTextSelected: {
    color: '#FFFFFF',
    fontFamily: FontFamily.semiBold,
  },
  optionPillUrgentText: {
    color: '#FFFFFF',
    fontFamily: FontFamily.semiBold,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: Colors.errorContainer,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.error,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 2,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.sm,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  primaryBtnDisabled: {
    opacity: 0.45,
  },
  primaryBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    lineHeight: 18,
    color: '#FFFFFF',
  },
  secondaryBtn: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceContainerHighest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnDisabled: {
    opacity: 0.5,
  },
  secondaryBtnText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.onSurfaceVariant,
  },
  submittedBanner: {
    marginTop: 12,
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 3,
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 246, 0.22)',
  },
  submittedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  submittedTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.onSurface,
  },
  submittedSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  dismissedContainer: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainer,
    alignSelf: 'flex-start',
  },
  dismissedText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.outline,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
