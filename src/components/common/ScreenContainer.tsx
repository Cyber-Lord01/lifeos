import React from 'react';
import { View, ScrollView, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';

interface ScreenContainerProps {
  children: React.ReactNode;
  scrollable?: boolean;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  hasBottomDock?: boolean;
}

export const ScreenContainer: React.FC<ScreenContainerProps> = ({
  children,
  scrollable = true,
  style,
  contentContainerStyle,
  hasBottomDock = true,
}) => {
  const insets = useSafeAreaInsets();
  const { isDesktop, layout } = useTheme();

  const containerPaddingTop = Math.max(insets.top, 16);
  const containerPaddingBottom =
    hasBottomDock && !isDesktop
      ? Spacing.bottomDockOffset + insets.bottom + 16
      : Math.max(insets.bottom, 24);

  const desktopContentConstraint: ViewStyle | undefined = isDesktop
    ? {
        maxWidth: layout.desktop.maxContentWidth,
        width: '100%',
        alignSelf: 'center',
      }
    : undefined;

  if (scrollable) {
    return (
      <View style={[styles.root, style]}>
        <ScrollView
          style={styles.root}
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: containerPaddingTop,
              paddingBottom: containerPaddingBottom,
            },
            contentContainerStyle,
            desktopContentConstraint,
            isDesktop ? { paddingBottom: containerPaddingBottom } : undefined,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={[styles.root, style]}>
      <View
        style={[
          styles.fixedContent,
          {
            paddingTop: containerPaddingTop,
            paddingBottom: containerPaddingBottom,
          },
          desktopContentConstraint,
        ]}
      >
        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
  },
  fixedContent: {
    flex: 1,
    paddingHorizontal: Spacing.lg,
  },
});
