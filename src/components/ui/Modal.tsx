import React, { useEffect } from 'react';
import {
  Platform,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import * as RN from 'react-native';
import { X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

const SAFE_ABSOLUTE_FILL: ViewStyle = StyleSheet?.absoluteFill ?? {
  position: 'absolute',
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
};

export type ModalPresentation = 'adaptive' | 'dialog' | 'sheet';
export type ModalTone = 'default' | 'destructive';

export interface ModalProps {
  visible: boolean;
  onClose?: () => void;
  title?: string;
  subtitle?: string;
  presentation?: ModalPresentation;
  tone?: ModalTone;
  dismissible?: boolean;
  showHandle?: boolean;
  maxWidth?: number;
  footer?: React.ReactNode;
  children: React.ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Adaptive Obsidian Intelligence modal container.
 * Uses a centered dialog on desktop viewports and a bottom sheet on mobile viewports
 * unless overridden by `presentation`.
 */
export function Modal({
  visible,
  onClose,
  title,
  subtitle,
  presentation = 'adaptive',
  tone = 'default',
  dismissible = true,
  showHandle = false,
  maxWidth = 520,
  footer,
  children,
  contentStyle,
  testID,
}: ModalProps) {
  const { colors, elevation, typography, radii, space, isDesktop, motion, motionDuration } =
    useTheme();

  const resolvedPresentation: 'dialog' | 'sheet' =
    presentation === 'adaptive' ? (isDesktop ? 'dialog' : 'sheet') : presentation;
  const isSheet = resolvedPresentation === 'sheet';
  const isDestructive = tone === 'destructive';

  useEffect(() => {
    if (!visible || !dismissible || !onClose || Platform.OS !== 'web') {
      return;
    }
    const win = typeof window !== 'undefined' ? window : undefined;
    if (!win || typeof win.addEventListener !== 'function') {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    win.addEventListener('keydown', handleKeyDown);
    return () => {
      win.removeEventListener('keydown', handleKeyDown);
    };
  }, [visible, dismissible, onClose]);

  if (!visible) {
    return null;
  }

  const RNModal = (RN as { Modal?: React.ComponentType<any> }).Modal;
  const duration = motionDuration(motion.durationModalMs);
  const animationType = duration === 0 ? 'none' : isSheet ? 'slide' : 'fade';

  const body = (
    <View
      testID={testID}
      accessibilityViewIsModal
      style={[
        styles.backdrop,
        {
          backgroundColor: colors.overlayBackdrop,
          justifyContent: isSheet ? 'flex-end' : 'center',
          alignItems: 'center',
          paddingHorizontal: isSheet ? 0 : space.space5,
          paddingVertical: isSheet ? 0 : space.space6,
        },
      ]}
    >
      {dismissible && onClose ? (
        <TouchableOpacity
          activeOpacity={1}
          accessibilityRole="button"
          accessibilityLabel="Close overlay"
          onPress={onClose}
          style={SAFE_ABSOLUTE_FILL}
        />
      ) : null}

      <View
        style={[
          elevation.floating,
          isSheet
            ? {
                width: '100%',
                maxWidth: isDesktop ? maxWidth : '100%',
                borderBottomLeftRadius: 0,
                borderBottomRightRadius: 0,
                borderTopLeftRadius: radii.dialog,
                borderTopRightRadius: radii.dialog,
                maxHeight: '90%',
              }
            : {
                width: '100%',
                maxWidth,
                borderRadius: radii.dialog,
                maxHeight: '88%',
              },
          {
            backgroundColor: colors.surfacePrimary,
            borderColor: isDestructive ? colors.danger : colors.borderSubtle,
            paddingTop: isSheet && showHandle ? space.space3 : space.space5,
            paddingBottom: isSheet ? space.space6 : space.space5,
            paddingHorizontal: space.space5,
          },
          contentStyle,
        ]}
      >
        {isSheet && showHandle ? (
          <View style={styles.handleRow}>
            <View style={[styles.handleBar, { backgroundColor: colors.borderSubtle }]} />
          </View>
        ) : null}

        {title || subtitle || (dismissible && onClose) ? (
          <View style={[styles.headerRow, { marginBottom: space.space4 }]}>
            <View style={styles.headerCopy}>
              {title ? (
                <Text style={[typography.h3, isDestructive && { color: colors.danger }]}>
                  {title}
                </Text>
              ) : null}
              {subtitle ? (
                <Text style={[typography.bodySmall, { marginTop: space.space1 }]}>{subtitle}</Text>
              ) : null}
            </View>
            {dismissible && onClose ? (
              <TouchableOpacity
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close dialog"
                style={[
                  styles.closeButton,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderColor: colors.borderSubtle,
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollBody}
        >
          {children}
        </ScrollView>

        {footer ? (
          <View
            style={[
              styles.footerRow,
              {
                marginTop: space.space4,
                paddingTop: space.space4,
                borderTopColor: colors.borderSubtle,
              },
            ]}
          >
            {footer}
          </View>
        ) : null}
      </View>
    </View>
  );

  if (RNModal) {
    return (
      <RNModal
        visible={visible}
        transparent
        animationType={animationType}
        onRequestClose={dismissible ? onClose : undefined}
      >
        {body}
      </RNModal>
    );
  }

  return body;
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    position: 'relative',
  },
  handleRow: {
    alignItems: 'center',
    marginBottom: 10,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 999,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerCopy: {
    flex: 1,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    flexGrow: 0,
  },
  footerRow: {
    borderTopWidth: 1,
  },
});
