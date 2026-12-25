import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Inbox } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { Button } from './Button';

export interface StateSurfaceProps {
  title: string;
  description?: string;
  icon: React.ReactNode;
  iconBackgroundColor: string;
  iconBorderColor: string;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: 'primary' | 'secondary' | 'destructive';
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Shared layout primitive backing EmptyState and ErrorState views.
 */
export function StateSurface({
  title,
  description,
  icon,
  iconBackgroundColor,
  iconBorderColor,
  actionLabel,
  onAction,
  actionVariant = 'primary',
  secondaryLabel,
  onSecondaryAction,
  style,
  testID,
}: StateSurfaceProps) {
  const { elevation, typography, radii, space } = useTheme();

  return (
    <View
      testID={testID}
      style={[
        elevation.standard,
        styles.container,
        {
          padding: space.space6,
          borderRadius: radii.xl,
          gap: space.space3,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: iconBackgroundColor,
            borderColor: iconBorderColor,
            borderRadius: radii.pill,
          },
        ]}
      >
        {icon}
      </View>

      <Text style={[typography.h3, styles.centeredText]}>{title}</Text>

      {description ? (
        <Text style={[typography.body, styles.centeredText, { opacity: 0.9 }]}>{description}</Text>
      ) : null}

      {actionLabel && onAction ? (
        <View style={[styles.actionsRow, { marginTop: space.space2 }]}>
          <Button label={actionLabel} onPress={onAction} variant={actionVariant} size="md" />
          {secondaryLabel && onSecondaryAction ? (
            <Button
              label={secondaryLabel}
              onPress={onSecondaryAction}
              variant="secondary"
              size="md"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Section 10 EmptyState component explaining absence of content and offering next actions.
 */
export function EmptyState({
  title,
  description,
  icon,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  style,
  testID,
}: EmptyStateProps) {
  const { colors } = useTheme();

  return (
    <StateSurface
      testID={testID}
      title={title}
      description={description}
      icon={icon ?? <Inbox size={22} color={colors.accentCyan} />}
      iconBackgroundColor={colors.cyanTint}
      iconBorderColor={colors.borderActive}
      actionLabel={actionLabel}
      onAction={onAction}
      actionVariant="primary"
      secondaryLabel={secondaryLabel}
      onSecondaryAction={onSecondaryAction}
      style={style}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centeredText: {
    textAlign: 'center',
    maxWidth: 380,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
});
