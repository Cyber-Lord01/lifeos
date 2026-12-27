import React, { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import {
  CopilotActivityPresentation,
  CopilotActivityStage,
} from '../../utils/chatStreaming';
import {
  AIActivityLoader,
  AIActivityLoaderVariant,
} from './AIActivityLoader';

interface CopilotActivityIndicatorProps {
  activity: CopilotActivityPresentation;
  variant?: AIActivityLoaderVariant;
  operationKey?: string | number;
  startedAtMs?: number;
}

const INITIATING_LOADING_STAGES: ReadonlySet<CopilotActivityStage> = new Set([
  'thinking',
  'understanding',
  'searching_tasks',
  'checking_calendar',
  'confirming_task',
  'cancelling_task',
]);

/**
 * Beautiful UI theme-matched AI activity indicator powered by AIActivityLoader
 * for in-flight operations and a whisper-light completion pill for finished actions.
 */
export const CopilotActivityIndicator: React.FC<CopilotActivityIndicatorProps> = ({
  activity,
  variant = 'drive',
  operationKey,
  startedAtMs,
}) => {
  const { colors, fonts, isDark } = useTheme();
  const isVisible = activity.stage !== 'idle' && Boolean(activity.label);

  const fallbackCycleRef = useRef<number>(0);
  const wasVisibleRef = useRef<boolean>(false);
  const prevStageRef = useRef<CopilotActivityStage>('idle');

  if (operationKey === undefined) {
    if (!isVisible) {
      wasVisibleRef.current = false;
      prevStageRef.current = 'idle';
    } else {
      const becameVisible = !wasVisibleRef.current;
      const enteredNewActionStage =
        prevStageRef.current !== activity.stage &&
        INITIATING_LOADING_STAGES.has(activity.stage);

      if (becameVisible || enteredNewActionStage) {
        fallbackCycleRef.current += 1;
      }
      wasVisibleRef.current = true;
      prevStageRef.current = activity.stage;
    }
  }

  if (!isVisible) {
    return null;
  }

  const palette =
    activity.tone === 'amber'
      ? {
          accent: colors.warning,
          borderColor: colors.borderSubtle,
          badgeBg: colors.warningTint,
          textColor: colors.textSecondary,
        }
      : activity.tone === 'emerald'
        ? {
            accent: colors.success,
            borderColor: colors.borderSubtle,
            badgeBg: colors.successTint,
            textColor: colors.textPrimary,
          }
        : {
            accent: colors.accentBlue,
            borderColor: colors.borderSubtle,
            badgeBg: colors.blueTint,
            textColor: colors.textSecondary,
          };

  if (!activity.isAnimated) {
    return (
      <View
        style={styles.wrapper}
        testID="copilot-activity-indicator"
        accessibilityRole="text"
        accessibilityLiveRegion="polite"
        accessibilityLabel={activity.label}
      >
        <View
          style={[
            styles.inlinePill,
            {
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.05)'
                : 'rgba(255, 255, 255, 0.72)',
              borderColor: palette.borderColor,
            },
          ]}
        >
          <View
            style={[
              styles.iconBadge,
              {
                backgroundColor: palette.badgeBg,
              },
            ]}
          >
            <CheckCircle2 size={13} color={palette.accent} strokeWidth={2.3} />
          </View>
          <Text
            style={[
              styles.labelText,
              { fontFamily: fonts.medium, color: palette.textColor },
            ]}
            testID="copilot-activity-label"
            numberOfLines={1}
          >
            {activity.label}
          </Text>
        </View>
      </View>
    );
  }

  const showTimer = activity.stage !== 'awaiting_approval';
  const resolvedOpKey = operationKey ?? `op-${fallbackCycleRef.current}`;

  return (
    <AIActivityLoader
      variant={variant}
      label={activity.label}
      isAnimating
      showTimer={showTimer}
      operationKey={resolvedOpKey}
      startedAtMs={startedAtMs}
      accentColor={palette.accent}
      borderColor={palette.borderColor}
      badgeBg={palette.badgeBg}
      textColor={palette.textColor}
      accessibilityRole="progressbar"
      testID="copilot-activity-indicator"
      labelTestID="copilot-activity-label"
      timerTestID="copilot-activity-timer"
    />
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    alignItems: 'flex-start',
  },
  inlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  iconBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelText: {
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: -0.1,
    flexShrink: 1,
  },
});
