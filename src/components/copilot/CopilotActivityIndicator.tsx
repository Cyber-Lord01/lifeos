import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CheckCircle2, Clock, Sparkles } from 'lucide-react-native';
import { Fonts as FontFamily } from '../../constants/theme';
import {
  CopilotActivityPresentation,
  CopilotActivityTone,
} from '../../utils/chatStreaming';

interface CopilotActivityIndicatorProps {
  activity: CopilotActivityPresentation;
}

const TONE_PALETTE: Record<
  CopilotActivityTone,
  {
    accent: string;
    secondaryAccent: string;
    borderColor: string;
    badgeBg: string;
    textColor: string;
  }
> = {
  cyan: {
    accent: '#22D3EE',
    secondaryAccent: '#14B8A6',
    borderColor: 'rgba(34, 211, 238, 0.34)',
    badgeBg: 'rgba(20, 184, 166, 0.18)',
    textColor: '#ECFEFF',
  },
  amber: {
    accent: '#FBBF24',
    secondaryAccent: '#F59E0B',
    borderColor: 'rgba(251, 191, 36, 0.36)',
    badgeBg: 'rgba(245, 158, 11, 0.18)',
    textColor: '#FEF3C7',
  },
  emerald: {
    accent: '#2DD4BF',
    secondaryAccent: '#10B981',
    borderColor: 'rgba(45, 212, 191, 0.38)',
    badgeBg: 'rgba(20, 184, 166, 0.22)',
    textColor: '#CCFBF1',
  },
};

function hasAnimatedRuntime(): boolean {
  return (
    typeof Animated?.Value === 'function' &&
    typeof Animated?.loop === 'function' &&
    typeof Animated?.sequence === 'function' &&
    typeof Animated?.timing === 'function' &&
    typeof Animated?.View !== 'undefined'
  );
}

/**
 * Dark glassmorphic animated activity indicator with cyan/teal accents.
 * Communicates truthful request, reveal, and action states while cleaning up loops safely.
 */
export const CopilotActivityIndicator: React.FC<CopilotActivityIndicatorProps> = ({
  activity,
}) => {
  const animatedAvailable = hasAnimatedRuntime();
  const [reduceMotion, setReduceMotion] = useState(false);

  const pulseRef = useRef(animatedAvailable ? new Animated.Value(0.85) : null);
  const dot1Ref = useRef(animatedAvailable ? new Animated.Value(0.35) : null);
  const dot2Ref = useRef(animatedAvailable ? new Animated.Value(0.35) : null);
  const dot3Ref = useRef(animatedAvailable ? new Animated.Value(0.35) : null);

  useEffect(() => {
    let mounted = true;
    if (typeof AccessibilityInfo?.isReduceMotionEnabled === 'function') {
      void AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          if (mounted) setReduceMotion(Boolean(enabled));
        })
        .catch(() => {
          // Ignore environments without AccessibilityInfo support
        });
    }
    return () => {
      mounted = false;
    };
  }, []);

  const isVisible = activity.stage !== 'idle' && Boolean(activity.label);
  const shouldAnimate =
    animatedAvailable && isVisible && activity.isAnimated && !reduceMotion;

  useEffect(() => {
    const pulseVal = pulseRef.current;
    const dots = [dot1Ref.current, dot2Ref.current, dot3Ref.current];
    if (!shouldAnimate || !pulseVal || dots.some((d) => !d)) {
      pulseVal?.setValue(1);
      dots.forEach((d) => d?.setValue(0.9));
      return;
    }

    const easing =
      typeof Easing?.inOut === 'function' && typeof Easing?.sin === 'function'
        ? Easing.inOut(Easing.sin)
        : undefined;

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseVal, {
          toValue: 1.08,
          duration: 800,
          ...(easing ? { easing } : {}),
          useNativeDriver: false,
        }),
        Animated.timing(pulseVal, {
          toValue: 0.9,
          duration: 800,
          ...(easing ? { easing } : {}),
          useNativeDriver: false,
        }),
      ])
    );

    const dotLoops = dots.map((dotVal, idx) =>
      Animated.loop(
        Animated.sequence([
          ...(idx > 0
            ? [
                Animated.delay(idx * 170),
              ]
            : []),
          Animated.timing(dotVal!, {
            toValue: 1,
            duration: 420,
            ...(easing ? { easing } : {}),
            useNativeDriver: false,
          }),
          Animated.timing(dotVal!, {
            toValue: 0.3,
            duration: 540,
            ...(easing ? { easing } : {}),
            useNativeDriver: false,
          }),
          ...(idx < dots.length - 1
            ? [
                Animated.delay((dots.length - 1 - idx) * 140),
              ]
            : []),
        ])
      )
    );

    pulseLoop.start();
    dotLoops.forEach((loop) => loop.start());

    return () => {
      pulseLoop.stop();
      dotLoops.forEach((loop) => loop.stop());
    };
  }, [shouldAnimate, activity.stage]);

  if (!isVisible) {
    return null;
  }

  const palette = TONE_PALETTE[activity.tone];

  const renderLeadingIcon = () => {
    if (activity.stage === 'completed_task') {
      return <CheckCircle2 size={14} color={palette.accent} strokeWidth={2.3} />;
    }
    if (activity.stage === 'awaiting_approval') {
      return <Clock size={14} color={palette.accent} strokeWidth={2.2} />;
    }
    return <Sparkles size={14} color={palette.accent} strokeWidth={2.2} />;
  };

  const renderDots = () => {
    if (!activity.isAnimated) return null;

    if (animatedAvailable && dot1Ref.current && dot2Ref.current && dot3Ref.current) {
      const AnimView = Animated.View;
      const animatedDots = [dot1Ref.current, dot2Ref.current, dot3Ref.current];
      return (
        <View style={styles.dotsRow} accessibilityElementsHidden>
          {animatedDots.map((opacityVal, index) => (
            <AnimView
              key={`dot-${index}`}
              style={[
                styles.waveDot,
                {
                  backgroundColor:
                    index === 1 ? palette.secondaryAccent : palette.accent,
                  opacity: opacityVal,
                },
              ]}
            />
          ))}
        </View>
      );
    }

    return (
      <View style={styles.dotsRow} accessibilityElementsHidden>
        {[0, 1, 2].map((index) => (
          <View
            key={`static-dot-${index}`}
            style={[
              styles.waveDot,
              {
                backgroundColor:
                  index === 1 ? palette.secondaryAccent : palette.accent,
                opacity: 0.85,
              },
            ]}
          />
        ))}
      </View>
    );
  };

  const iconContainer =
    animatedAvailable && pulseRef.current && shouldAnimate ? (
      <Animated.View
        style={[
          styles.iconBadge,
          {
            backgroundColor: palette.badgeBg,
            borderColor: palette.borderColor,
            transform: [{ scale: pulseRef.current }],
          },
        ]}
      >
        {renderLeadingIcon()}
      </Animated.View>
    ) : (
      <View
        style={[
          styles.iconBadge,
          {
            backgroundColor: palette.badgeBg,
            borderColor: palette.borderColor,
          },
        ]}
      >
        {renderLeadingIcon()}
      </View>
    );

  return (
    <View
      style={styles.wrapper}
      testID="copilot-activity-indicator"
      accessibilityRole={activity.isAnimated ? 'progressbar' : 'text'}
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
        {iconContainer}
        <Text
          style={[styles.labelText, { color: palette.textColor }]}
          testID="copilot-activity-label"
          numberOfLines={1}
        >
          {activity.label}
        </Text>
        {renderDots()}
      </View>
    </View>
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
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderTopLeftRadius: 6,
    backgroundColor: 'rgba(11, 18, 32, 0.9)',
    borderWidth: 1,
    shadowColor: '#06B6D4',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 3,
  },
  iconBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0.1,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 2,
  },
  waveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
});
