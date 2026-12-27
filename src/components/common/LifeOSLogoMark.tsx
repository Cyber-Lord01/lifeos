import React from 'react';
import { Image, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

let LOGO_ASSET: number | { uri: string } | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  LOGO_ASSET = require('../../../assets/images/icon.png');
} catch {
  LOGO_ASSET = null;
}

const HAS_IMAGE = Boolean(Image && LOGO_ASSET !== null);

export interface LifeOSLogoMarkProps {
  size?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Official LifeOS Precision Monolith L Liquid Glass logo mark.
 * Renders the cropped Liquid Glass squircle icon asset across Web/iOS/Android
 * and degrades gracefully to a crisp geometric L monogram in minimal Node test mocks.
 */
export const LifeOSLogoMark: React.FC<LifeOSLogoMarkProps> = ({
  size = 56,
  style,
  testID,
}) => {
  const { colors, fonts, shadows } = useTheme();
  const radius = Math.round(size * 0.27);

  if (HAS_IMAGE && LOGO_ASSET !== null) {
    return (
      <View
        testID={testID}
        style={[
          styles.frame,
          shadows.subtle,
          {
            width: size,
            height: size,
            borderRadius: radius,
          },
          style,
        ]}
      >
        <Image
          source={LOGO_ASSET as any}
          resizeMode="cover"
          style={{
            width: size,
            height: size,
            borderRadius: radius,
          }}
          accessibilityLabel="LifeOS logo"
        />
      </View>
    );
  }

  return (
    <View
      testID={testID}
      style={[
        styles.fallback,
        shadows.subtle,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderActive,
        },
        style,
      ]}
    >
      <Text
        style={{
          fontFamily: fonts.bold,
          fontSize: Math.round(size * 0.48),
          color: colors.textPrimary,
          letterSpacing: -0.6,
        }}
      >
        L
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallback: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
