import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Sparkles, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { AnimatedDisclosure } from '../ui/MotionPrimitives';

export interface AiInsightCardProps {
  /** Renders as a quiet inline strip tucked inside the Hero Today card. */
  inline?: boolean;
  onNotify?: (message: string, onUndo?: () => void) => void;
}

/**
 * Quiet, matte expandable AI Insight strip with inline confirmation drawer.
 * Preserves explicit confirmation before mutating schedule and respects
 * companionInsightFrequency === 'Paused' and dismiss state.
 */
export const AiInsightCard: React.FC<AiInsightCardProps> = ({
  inline = true,
  onNotify,
}) => {
  const {
    user,
    hasInsightDismissed,
    isInsightRescheduled,
    dismissInsight,
    rescheduleConflictingMeeting,
  } = useLifeOS();
  const { colors, fonts, radii } = useTheme();
  const [reviewOpen, setReviewOpen] = useState(false);

  if (hasInsightDismissed || user.companionInsightFrequency === 'Paused') {
    return null;
  }

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const handleConfirm = () => {
    rescheduleConflictingMeeting();
    setReviewOpen(false);
    onNotify?.('Schedule adjusted to 7:45 PM');
  };

  const handleDismiss = () => {
    setReviewOpen(false);
    dismissInsight();
    onNotify?.('Suggestion dismissed');
  };

  return (
    <View
      testID="dashboard-ai-insight-card"
      style={[
        inline
          ? [styles.inlineStrip, { borderTopColor: colors.borderSubtle }]
          : [
              styles.standaloneCard,
              {
                backgroundColor: colors.surfacePrimary,
                borderColor: colors.borderSubtle,
              },
            ],
      ]}
    >
      <View style={styles.topRow}>
        <View style={styles.leftRow}>
          <View style={[styles.iconCircle, { backgroundColor: colors.surfaceSecondary }]}>
            <Sparkles size={12} color={colors.textPrimary} strokeWidth={2.2} />
          </View>

          {isInsightRescheduled ? (
            <Text
              numberOfLines={2}
              style={[styles.summaryText, { fontFamily: fonts.regular, color: colors.textSecondary }]}
            >
              <Text style={{ fontFamily: fonts.semiBold, color: colors.success }}>Moved</Text> ·
              Evening cardio set to 7:45 PM
            </Text>
          ) : (
            <Text
              numberOfLines={2}
              style={[styles.summaryText, { fontFamily: fonts.regular, color: colors.textSecondary }]}
            >
              Move evening run to{' '}
              <Text style={{ fontFamily: fonts.semiBold, color: colors.textPrimary }}>7:45 PM</Text>?
            </Text>
          )}
        </View>

        <View style={styles.rightActions}>
          {!isInsightRescheduled ? (
            <Pressable
              testID="ai-insight-reschedule-btn"
              onPress={() => setReviewOpen((prev) => !prev)}
              style={({ pressed }) => [
                styles.reviewPill,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderRadius: radii.pill,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Review suggested schedule adjustment"
            >
              <Text
                style={[
                  styles.reviewText,
                  { fontFamily: fonts.semiBold, color: colors.textPrimary },
                ]}
              >
                {reviewOpen ? 'Close' : 'Review'}
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            testID="ai-insight-dismiss-btn"
            onPress={handleDismiss}
            hitSlop={8}
            style={({ pressed }) => [styles.dismissBtn, webPointer, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Dismiss suggestion"
          >
            <X size={15} color={colors.textMuted} strokeWidth={2} />
          </Pressable>
        </View>
      </View>

      {/* Inline Smooth Confirmation Drawer (explicit confirmation preserved) */}
      <AnimatedDisclosure open={reviewOpen && !isInsightRescheduled} testID="ai-insight-confirm-drawer">
        <View
          style={[
            styles.confirmBox,
            { backgroundColor: colors.surfaceSecondary },
          ]}
        >
          <Text
            style={[
              styles.confirmDescription,
              { fontFamily: fonts.regular, color: colors.textSecondary },
            ]}
          >
            Moves <Text style={{ fontFamily: fonts.semiBold, color: colors.textPrimary }}>Evening Cardio</Text>{' '}
            from 5:30 PM to 7:45 PM so your 3:00 PM Deep Work block stays uninterrupted.
          </Text>

          <View style={styles.confirmActions}>
            <Pressable
              onPress={() => setReviewOpen(false)}
              style={({ pressed }) => [
                styles.cancelPill,
                { backgroundColor: colors.surfacePrimary, borderRadius: radii.pill },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Cancel schedule adjustment"
            >
              <Text style={[styles.actionLabel, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                Cancel
              </Text>
            </Pressable>

            <Pressable
              testID="ai-insight-confirm-move-btn"
              onPress={handleConfirm}
              style={({ pressed }) => [
                styles.confirmPill,
                { backgroundColor: colors.accentCyan, borderRadius: radii.pill },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Confirm schedule adjustment to 7:45 PM"
            >
              <Text style={[styles.actionLabel, { fontFamily: fonts.semiBold, color: colors.onAccentCyan }]}>
                Confirm move
              </Text>
            </Pressable>
          </View>
        </View>
      </AnimatedDisclosure>
    </View>
  );
};

const styles = StyleSheet.create({
  inlineStrip: {
    marginTop: 18,
    paddingTop: 16,
    borderTopWidth: 1,
  },
  standaloneCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  iconCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryText: {
    fontSize: 12.5,
    lineHeight: 17,
    flex: 1,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  reviewPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  reviewText: {
    fontSize: 12,
    lineHeight: 16,
  },
  dismissBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBox: {
    marginTop: 12,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  confirmDescription: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  confirmActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  cancelPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  confirmPill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  actionLabel: {
    fontSize: 12,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.96 }],
  },
});
