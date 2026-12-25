import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { Badge, BadgeTone } from './Badge';
import { Card } from './Card';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';
import { LoadingState } from './LoadingState';

export interface ChartLegendItem {
  label: string;
  color?: string;
  value?: string;
  shape?: 'dot' | 'line' | 'square';
}

export interface ChartContainerProps {
  title: string;
  subtitle?: string;
  headlineValue?: string;
  headlineDeltaLabel?: string;
  headlineDeltaTone?: BadgeTone;
  legend?: readonly ChartLegendItem[];
  loading?: boolean;
  empty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  error?: string;
  onRetry?: () => void;
  footer?: React.ReactNode;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Section 8 Chart & Data Visualization container ensuring tabular summary metrics,
 * accessible legends (shape + label + color), and consistent loading/empty/error states.
 */
export function ChartContainer({
  title,
  subtitle,
  headlineValue,
  headlineDeltaLabel,
  headlineDeltaTone = 'teal',
  legend,
  loading = false,
  empty = false,
  emptyTitle = 'No data available',
  emptyDescription = 'Activity recorded here will appear once data is logged.',
  error,
  onRetry,
  footer,
  children,
  style,
  testID,
}: ChartContainerProps) {
  const { colors, chart, typography, space, radii } = useTheme();

  const headerRight =
    headlineDeltaLabel ? (
      <Badge label={headlineDeltaLabel} tone={headlineDeltaTone} size="sm" />
    ) : undefined;

  return (
    <Card
      testID={testID}
      purpose="summary"
      title={title}
      subtitle={subtitle}
      headerRight={headerRight}
      footer={footer}
      style={style}
    >
      {headlineValue ? (
        <Text
          style={[
            typography.h1,
            typography.tabular,
            { marginBottom: space.space3, color: colors.textPrimary },
          ]}
        >
          {headlineValue}
        </Text>
      ) : null}

      {error ? (
        <ErrorState description={error} onRetry={onRetry} />
      ) : loading ? (
        <LoadingState variant="skeleton" rows={3} compact />
      ) : empty ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <View style={styles.chartBody}>{children}</View>
      )}

      {!error && !loading && !empty && legend && legend.length > 0 ? (
        <View style={[styles.legendRow, { marginTop: space.space4, gap: space.space4 }]}>
          {legend.map((item, idx) => {
            const swatchColor =
              item.color ?? (idx % 2 === 0 ? chart.primarySeries : chart.secondarySeries);
            const shape = item.shape ?? 'dot';
            return (
              <View key={`${item.label}-${idx}`} style={styles.legendItem}>
                <View
                  style={[
                    shape === 'line'
                      ? styles.legendLine
                      : shape === 'square'
                        ? styles.legendSquare
                        : styles.legendDot,
                    {
                      backgroundColor: swatchColor,
                      borderRadius: shape === 'dot' ? radii.pill : 2,
                    },
                  ]}
                />
                <Text style={typography.bodySmall}>{item.label}</Text>
                {item.value ? (
                  <Text style={[typography.bodySmall, typography.tabular, { color: colors.textPrimary }]}>
                    {item.value}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  chartBody: {
    width: '100%',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
  },
  legendSquare: {
    width: 9,
    height: 9,
  },
  legendLine: {
    width: 14,
    height: 3,
  },
});
