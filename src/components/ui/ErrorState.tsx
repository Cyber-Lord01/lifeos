import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { StateSurface } from './EmptyState';

export interface ErrorStateProps {
  title?: string;
  description: string;
  retryLabel?: string;
  onRetry?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Section 10 ErrorState component highlighting failure recovery without exposing internals.
 */
export function ErrorState({
  title = 'Something went wrong',
  description,
  retryLabel = 'Try again',
  onRetry,
  secondaryLabel,
  onSecondaryAction,
  icon,
  style,
  testID,
}: ErrorStateProps) {
  const { colors } = useTheme();

  return (
    <StateSurface
      testID={testID}
      title={title}
      description={description}
      icon={icon ?? <AlertTriangle size={22} color={colors.danger} />}
      iconBackgroundColor={colors.dangerTint}
      iconBorderColor={colors.danger}
      actionLabel={onRetry ? retryLabel : undefined}
      onAction={onRetry}
      actionVariant="secondary"
      secondaryLabel={secondaryLabel}
      onSecondaryAction={onSecondaryAction}
      style={style}
    />
  );
}
