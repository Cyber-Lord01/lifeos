import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

export type ContainerWidthPreset = 'content' | 'form' | 'conversation';

export interface ResponsiveContainerProps {
  children: React.ReactNode;
  maxWidth?: ContainerWidthPreset | number;
  withHorizontalPadding?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Centers content within Section 4 responsive width rules across mobile (390px)
 * and desktop (1280px) viewports without stretching forms or chat columns too wide.
 */
export function ResponsiveContainer({
  children,
  maxWidth = 'content',
  withHorizontalPadding = true,
  style,
  testID,
}: ResponsiveContainerProps) {
  const { layout, isDesktop } = useTheme();

  const resolvedMaxWidth =
    typeof maxWidth === 'number'
      ? maxWidth
      : maxWidth === 'form'
        ? layout.desktop.maxFormWidth
        : maxWidth === 'conversation'
          ? layout.desktop.maxConversationWidth
          : layout.desktop.maxContentWidth;

  const horizontalPadding = withHorizontalPadding
    ? isDesktop
      ? layout.desktop.horizontalPadding
      : layout.mobile.horizontalPadding
    : 0;

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          maxWidth: resolvedMaxWidth,
          paddingHorizontal: horizontalPadding,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export interface ResponsiveGridProps {
  children: React.ReactNode;
  desktopColumns?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Adaptive single-column mobile / multi-column desktop layout grid.
 */
export function ResponsiveGrid({
  children,
  desktopColumns = 2,
  style,
  testID,
}: ResponsiveGridProps) {
  const { isDesktop, layout } = useTheme();
  const gap = isDesktop ? layout.desktop.cardSpacing : layout.mobile.cardSpacing;
  const items = React.Children.toArray(children);

  if (!isDesktop || desktopColumns <= 1) {
    return (
      <View testID={testID} style={[styles.stack, { gap }, style]}>
        {items}
      </View>
    );
  }

  return (
    <View testID={testID} style={[styles.gridRow, { gap }, style]}>
      {items.map((child, idx) => (
        <View
          key={idx}
          style={{
            flexBasis: `${100 / desktopColumns - 2}%`,
            flexGrow: 1,
            minWidth: 260,
          }}
        >
          {child}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignSelf: 'center',
  },
  stack: {
    width: '100%',
    flexDirection: 'column',
  },
  gridRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'stretch',
  },
});
