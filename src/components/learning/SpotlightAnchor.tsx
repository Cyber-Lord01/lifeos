import React, { useEffect, useRef } from 'react';
import { Platform, StyleProp, View, ViewStyle } from 'react-native';
import { SpotlightRect, useLearning } from '../../context/LearningContext';

export interface SpotlightAnchorProps {
  id: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Cross-platform measurement wrapper for interactive tutorial spotlights.
 * Uses native `measureInWindow` on Android/iOS and falls back to DOM bounding rect on web.
 * Safe to render outside `<LearningProvider>` (becomes a transparent View).
 */
export const SpotlightAnchor: React.FC<SpotlightAnchorProps> = ({
  id,
  style,
  children,
}) => {
  const { registerTarget, unregisterTarget } = useLearning();
  const viewRef = useRef<View | null>(null);

  useEffect(() => {
    const measure = (): Promise<SpotlightRect | null> =>
      new Promise((resolve) => {
        const node = viewRef.current as
          | (View & {
              measureInWindow?: (
                cb: (x: number, y: number, width: number, height: number) => void
              ) => void;
              getBoundingClientRect?: () => DOMRect;
            })
          | null;

        if (!node) {
          resolve(null);
          return;
        }

        if (typeof node.measureInWindow === 'function') {
          try {
            node.measureInWindow((x, y, width, height) => {
              if (
                Number.isFinite(x) &&
                Number.isFinite(y) &&
                Number.isFinite(width) &&
                Number.isFinite(height) &&
                width > 0 &&
                height > 0
              ) {
                resolve({ x, y, width, height });
              } else {
                resolve(null);
              }
            });
            return;
          } catch {
            // Fall through to DOM fallback on web
          }
        }

        if (Platform.OS === 'web' && typeof node.getBoundingClientRect === 'function') {
          try {
            const rect = node.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              resolve({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
              return;
            }
          } catch {
            // Ignore
          }
        }

        resolve(null);
      });

    registerTarget(id, measure);
    return () => {
      unregisterTarget(id, measure);
    };
  }, [id, registerTarget, unregisterTarget]);

  return (
    <View ref={viewRef} collapsable={false} style={style}>
      {children}
    </View>
  );
};
