import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Sprout, CheckCircle2, Check } from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';
import { ChatMessage } from '../../types';

interface CopilotMessageItemProps {
  message: ChatMessage;
  onApplyBentoAction: (actionId: string) => void;
  onCancelBentoAction: (actionId: string) => void;
}

export const CopilotMessageItem: React.FC<CopilotMessageItemProps> = ({
  message,
  onApplyBentoAction,
  onCancelBentoAction,
}) => {
  if (message.sender === 'user') {
    return (
      <View style={styles.userRowWrap}>
        <View style={styles.userBubble}>
          <Text style={styles.userBubbleText}>{message.text}</Text>
        </View>
        <Text style={styles.userTimestamp}>{message.timestamp}</Text>
      </View>
    );
  }

  const bento = message.bentoAction;

  return (
    <View style={styles.assistantRowWrap}>
      {/* Left Botanical Companion Avatar */}
      <View style={styles.botAvatarCircle}>
        <Sprout size={17} color={Colors.primary} strokeWidth={2.1} />
      </View>

      {/* Right Message Card & Timestamp */}
      <View style={styles.assistantCol}>
        <View style={styles.assistantCard}>
          {/* Main Body Text (supports optional highlighted span) */}
          <Text style={styles.assistantBodyText}>
            {message.text}
            {message.highlightedSpan ? (
              <Text style={styles.highlightedSpanText}>
                {message.highlightedSpan}
              </Text>
            ) : null}
            {message.trailingText || ''}
          </Text>

          {/* Optional Synced Pill Badge */}
          {message.syncedBadgeText ? (
            <View style={styles.syncedPill}>
              <CheckCircle2
                size={15}
                color={Colors.primary}
                strokeWidth={2.2}
              />
              <Text style={styles.syncedPillText}>
                {message.syncedBadgeText}
              </Text>
            </View>
          ) : null}

          {/* Optional Interactive Proposed Adjustment Bento Mini-Card */}
          {bento && !bento.cancelled ? (
            <View style={styles.bentoCard}>
              {/* Bento Header */}
              <View style={styles.bentoHeaderRow}>
                <Text style={styles.bentoOverline}>
                  {bento.headerOverline || 'SMART ALIGNMENT'}
                </Text>
                <Text style={styles.bentoDateRight}>
                  {bento.headerRightLabel || 'Thu, Oct 26'}
                </Text>
              </View>

              {/* Bento Bullets */}
              {bento.bullets && bento.bullets.length > 0 ? (
                <View style={styles.bulletsStack}>
                  {bento.bullets.map((bullet, idx) => (
                    <View key={`${bento.id}-b-${idx}`} style={styles.bulletRow}>
                      <View
                        style={[
                          styles.bulletDot,
                          bullet.dotTone === 'primary'
                            ? styles.bulletDotPrimary
                            : styles.bulletDotSecondary,
                        ]}
                      />
                      <View style={styles.bulletTextCol}>
                        <Text style={styles.bulletTitle}>{bullet.title}</Text>
                        <Text style={styles.bulletSubtitle}>
                          {bullet.subtitle}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.bulletRow}>
                  <View style={[styles.bulletDot, styles.bulletDotPrimary]} />
                  <View style={styles.bulletTextCol}>
                    <Text style={styles.bulletTitle}>{bento.title}</Text>
                    <Text style={styles.bulletSubtitle}>
                      {bento.description}
                    </Text>
                  </View>
                </View>
              )}

              {/* Action Buttons Row */}
              <View style={styles.bentoActionsRow}>
                <Pressable
                  onPress={() => onApplyBentoAction(bento.id)}
                  disabled={Boolean(bento.applied)}
                  style={({ pressed }) => [
                    styles.bentoPrimaryBtn,
                    bento.applied && styles.bentoPrimaryBtnApplied,
                    pressed && !bento.applied && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    bento.applied
                      ? bento.appliedLabel || 'Applied to Calendar'
                      : bento.primaryActionLabel
                  }
                  hitSlop={8}
                >
                  {bento.applied && (
                    <Check size={14} color="#FFFFFF" strokeWidth={2.4} />
                  )}
                  <Text style={styles.bentoPrimaryBtnText}>
                    {bento.applied
                      ? bento.appliedLabel || 'Applied to Calendar'
                      : bento.primaryActionLabel}
                  </Text>
                </Pressable>

                {!bento.applied && (
                  <Pressable
                    onPress={() => onCancelBentoAction(bento.id)}
                    style={({ pressed }) => [
                      styles.bentoSecondaryBtn,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={bento.secondaryActionLabel}
                    hitSlop={8}
                  >
                    <Text style={styles.bentoSecondaryBtnText}>
                      {bento.secondaryActionLabel}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          ) : null}
        </View>

        <Text style={styles.assistantTimestamp}>{message.timestamp}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  userRowWrap: {
    alignItems: 'flex-end',
    paddingLeft: 40,
    width: '100%',
  },
  userBubble: {
    backgroundColor: '#2C3039', // inverse-surface
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    maxWidth: '86%',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 1,
  },
  userBubbleText: {
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 24,
    color: '#EEF0FC', // inverse-on-surface
  },
  userTimestamp: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.outline,
    marginTop: 4,
    marginRight: 4,
  },
  assistantRowWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingRight: 12,
    width: '100%',
  },
  botAvatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.primaryFixed, // #CDE9DF
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  assistantCol: {
    flex: 1,
    gap: 4,
  },
  assistantCard: {
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    borderRadius: 24,
    borderTopLeftRadius: 4,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.14)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 20,
    elevation: 2,
  },
  assistantBodyText: {
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 24,
    color: Colors.onSurface,
  },
  highlightedSpanText: {
    fontFamily: FontFamily.medium,
    color: Colors.primary,
  },
  syncedPill: {
    marginTop: 10,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(213, 231, 220, 0.45)', // secondary-container/40
  },
  syncedPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: '#3B4A42', // on-secondary-fixed-variant
  },
  bentoCard: {
    marginTop: 14,
    backgroundColor: Colors.surfaceContainerLow, // #F1F3FE
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  bentoHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(223, 226, 237, 0.7)',
  },
  bentoOverline: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.8,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  bentoDateRight: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.primary,
  },
  bulletsStack: {
    gap: 10,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  bulletDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 5,
  },
  bulletDotPrimary: {
    backgroundColor: Colors.primary, // #48615A
  },
  bulletDotSecondary: {
    backgroundColor: Colors.secondaryContainer, // #D5E7DC
  },
  bulletTextCol: {
    flex: 1,
  },
  bulletTitle: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurface,
  },
  bulletSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
    marginTop: 1,
  },
  bentoActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
  },
  bentoPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: Colors.primary, // #48615A
  },
  bentoPrimaryBtnApplied: {
    backgroundColor: Colors.secondary, // #52625A
  },
  bentoPrimaryBtnText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  bentoSecondaryBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerHighest, // #DFE2ED
    alignItems: 'center',
    justifyContent: 'center',
  },
  bentoSecondaryBtnText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  assistantTimestamp: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.outline,
    marginLeft: 4,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
