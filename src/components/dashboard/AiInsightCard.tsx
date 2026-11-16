import React, { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  Modal,
  StyleSheet,
} from 'react-native';
import { Sparkles, X, CalendarClock, CheckCircle2 } from 'lucide-react-native';
import { Colors, Fonts, Spacing, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

export const AiInsightCard: React.FC = () => {
  const {
    user,
    hasInsightDismissed,
    isInsightRescheduled,
    dismissInsight,
    rescheduleConflictingMeeting,
  } = useLifeOS();

  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Suppress insight if dismissed or if the user has paused companion insights in Profile settings
  if (hasInsightDismissed || user.companionInsightFrequency === 'Paused') {
    return null;
  }

  const handleConfirmReschedule = () => {
    rescheduleConflictingMeeting();
    setShowConfirmModal(false);
  };

  return (
    <>
      <View style={styles.card}>
        {/* Header Row */}
        <View style={styles.headerRow}>
          <View style={styles.badgeRow}>
            <View style={styles.iconCircle}>
              <Sparkles size={14} color={Colors.primary} strokeWidth={2.2} />
            </View>
            <Text style={styles.insightLabel}>AI INSIGHT</Text>
          </View>

          <Pressable
            onPress={dismissInsight}
            hitSlop={10}
            style={({ pressed }) => [
              styles.closeBtn,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Dismiss suggestion"
          >
            <X size={18} color={Colors.secondary} strokeWidth={2} />
          </Pressable>
        </View>

        {/* Body Copy */}
        {isInsightRescheduled ? (
          <View style={styles.confirmedRow}>
            <CheckCircle2 size={16} color={Colors.success} strokeWidth={2.2} />
            <Text style={styles.bodyText}>
              Afternoon schedule adjusted. Your cardio run and evening routines have been moved to{' '}
              <Text style={styles.boldText}>7:45 PM</Text> to protect your 3:00 PM Deep Work block and preserve evening Tennis.
            </Text>
          </View>
        ) : (
          <Text style={styles.bodyText}>
            You have a busy afternoon ahead with back-to-back reviews. Consider moving your workout to{' '}
            <Text style={styles.boldText}>7:45 PM</Text> (post-tennis) to safeguard deep focus.
          </Text>
        )}

        {/* Action Buttons */}
        {!isInsightRescheduled && (
          <View style={styles.actionsRow}>
            <Pressable
              onPress={() => setShowConfirmModal(true)}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Reschedule with confirmation"
            >
              <CalendarClock size={15} color={Colors.onPrimary} strokeWidth={2} />
              <Text style={styles.primaryButtonText}>Reschedule (1 tap)</Text>
            </Pressable>

            <Pressable
              onPress={dismissInsight}
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Dismiss insight"
            >
              <Text style={styles.secondaryButtonText}>Dismiss</Text>
            </Pressable>
          </View>
        )}
      </View>

      {/* Explicit Confirmation Modal for Schedule Mutation */}
      <Modal
        visible={showConfirmModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowConfirmModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.iconCircle}>
                <CalendarClock size={16} color={Colors.primary} />
              </View>
              <Text style={styles.modalTitle}>Confirm Schedule Adjustment</Text>
            </View>

            <Text style={styles.modalDescription}>
              LifeOS will move your evening cardio run from{' '}
              <Text style={styles.boldText}>5:30 PM</Text> to{' '}
              <Text style={styles.boldText}>7:45 PM</Text> (following Tennis with Marcus) so your 3:00 PM Deep Work block remains uninterrupted.
            </Text>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setShowConfirmModal(false)}
                style={({ pressed }) => [
                  styles.modalCancelBtn,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Cancel schedule adjustment"
                hitSlop={8}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>

              <Pressable
                onPress={handleConfirmReschedule}
                style={({ pressed }) => [
                  styles.modalConfirmBtn,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Confirm schedule adjustment to 7:45 PM"
                hitSlop={8}
              >
                <Text style={styles.modalConfirmText}>Confirm Move</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(228, 225, 239, 0.45)',
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    borderColor: 'rgba(228, 225, 239, 0.9)',
    padding: 18,
    marginBottom: 28,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.tertiaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  insightLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.7,
    color: Colors.onTertiaryFixed,
    textTransform: 'uppercase',
  },
  closeBtn: {
    padding: 2,
  },
  confirmedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  bodyText: {
    fontFamily: Fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: Colors.onSurface,
    flex: 1,
  },
  boldText: {
    fontFamily: Fonts.bold,
    color: Colors.onSurface,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
  },
  primaryButtonText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onPrimary,
  },
  secondaryButton: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
  },
  secondaryButtonText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(24, 28, 35, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    minHeight: 280,
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
  },
  modalTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  modalDescription: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    color: Colors.onSurfaceVariant,
    marginBottom: 28,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerLow,
  },
  modalCancelText: {
    fontFamily: Fonts.medium,
    fontSize: 13,
    color: Colors.secondary,
  },
  modalConfirmBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
  },
  modalConfirmText: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: Colors.onPrimary,
  },
});
