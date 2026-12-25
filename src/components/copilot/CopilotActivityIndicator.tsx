import React, { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import { BorderRadius, Colors, Fonts as FontFamily } from '../../constants/theme';
import {
  CopilotActivityPresentation,
  CopilotActivityStage,
  CopilotActivityTone,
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

const TONE_PALETTE: Record<
  CopilotActivityTone,
  {
    accent: string;
    borderColor: string;
    badgeBg: string;
    textColor: string;
  }
> = {
  cyan: {
    accent: Colors.cyanBlue,
    borderColor: 'rgba(56, 189, 248, 0.34)',
    badgeBg: 'rgba(20, 184, 166, 0.16)',
    textColor: '#ECFEFF',
  },
  amber: {
    accent: '#FBBF24',
    borderColor: 'rgba(251, 191, 36, 0.36)',
    badgeBg: 'rgba(245, 158, 11, 0.16)',
    textColor: '#FEF3C7',
  },
  emerald: {
    accent: '#2DD4BF',
    borderColor: 'rgba(45, 212, 191, 0.38)',
    badgeBg: 'rgba(20, 184, 166, 0.22)',
    textColor: '#CCFBF1',
  },
};

const INITIATING_LOADING_STAGES: ReadonlySet<CopilotActivityStage> = new Set([
  'thinking',
  'understanding',
  'searching_tasks',
  'checking_calendar',
  'confirming_task',
  'cancelling_task',
]);

/**
 * Dark cyber/glass AI activity indicator powered by AIActivityLoader for in-flight
 * operations and a crisp completion pill for finished actions.
 */
export const CopilotActivityIndicator: React.FC<CopilotActivityIndicatorProps> = ({
  activity,
  variant = 'drive',
  operationKey,
  startedAtMs,
}) => {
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

  const palette = TONE_PALETTE[activity.tone];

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
            styles.glassPill,
            {
              borderColor: palette.borderColor,
            },
          ]}
        >
          <View
            style={[
              styles.iconBadge,
              {
                backgroundColor: palette.badgeBg,
                borderColor: palette.borderColor,
              },
            ]}
          >
            <CheckCircle2 size={14} color={palette.accent} strokeWidth={2.3} />
          </View>
          <Text
            style={[styles.labelText, { color: palette.textColor }]}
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
  glassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: BorderRadius.xl,
    borderTopLeftRadius: BorderRadius.sm,
    backgroundColor: 'rgba(11, 18, 32, 0.92)',
    borderWidth: 1,
    shadowColor: Colors.deepNavy,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
    elevation: 3,
  },
  iconBadge: {
    width: 26,
    height: 26,
    borderRadius: BorderRadius.md - 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0.1,
    flexShrink: 1,
  },
});
