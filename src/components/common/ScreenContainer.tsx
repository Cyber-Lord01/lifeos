import React from 'react';
import { View, ScrollView, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Spacing } from '../../constants/theme';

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

  const containerPaddingTop = Math.max(insets.top, 16);
  const containerPaddingBottom = hasBottomDock
    ? Spacing.bottomDockOffset + insets.bottom + 16
    : insets.bottom + 16;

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
    <View
      style={[
        styles.root,
        styles.fixedContent,
        {
          paddingTop: containerPaddingTop,
          paddingBottom: containerPaddingBottom,
        },
        style,
      ]}
    >
      {children}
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
    paddingHorizontal: Spacing.lg,
  },
});
