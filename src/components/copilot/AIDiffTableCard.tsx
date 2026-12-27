import React, { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Check, CheckCircle2, Minus, Plus } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

export interface DiffChangeRow {
  id: string;
  kind: 'add' | 'remove' | 'update';
  label: string;
  detail: string;
}

export interface AIDiffTableCardProps {
  title: string;
  rows: DiffChangeRow[];
  onApplyChanges: (selectedIds: string[]) => Promise<void> | void;
  testID?: string;
}

/**
 * Beautiful UI (#14 Diff Table) batch change preview with red/green row tinting,
 * per-row checkboxes, live summary counter, and Apply N changes CTA.
 */
export const AIDiffTableCard: React.FC<AIDiffTableCardProps> = ({
  title,
  rows,
  onApplyChanges,
  testID = 'ai-diff-table-card',
}) => {
  const { colors, fonts, radii, isDark } = useTheme();
  const [selectedIds, setSelectedIds] = useState<string[]>(() => rows.map((r) => r.id));
  const [applied, setApplied] = useState(false);

  const toggleRow = (id: string) => {
    if (applied) return;
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const summaryText = useMemo(() => {
    const selected = rows.filter((r) => selectedIds.includes(r.id));
    const adds = selected.filter((r) => r.kind === 'add').length;
    const removes = selected.filter((r) => r.kind === 'remove').length;
    const updates = selected.filter((r) => r.kind === 'update').length;
    const parts: string[] = [];
    if (adds > 0) parts.push(`${adds} addition${adds === 1 ? '' : 's'}`);
    if (updates > 0) parts.push(`${updates} update${updates === 1 ? '' : 's'}`);
    if (removes > 0) parts.push(`${removes} removal${removes === 1 ? '' : 's'}`);
    return parts.join(' · ') || 'No changes selected';
  }, [rows, selectedIds]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        {
          backgroundColor: isDark
            ? 'rgba(255, 255, 255, 0.05)'
            : 'rgba(255, 255, 255, 0.58)',
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <Text
          style={[
            styles.title,
            { fontFamily: fonts.semiBold, color: colors.textPrimary },
          ]}
        >
          {title}
        </Text>
        <Text
          style={[
            styles.summaryText,
            { fontFamily: fonts.medium, color: colors.textMuted },
          ]}
        >
          {summaryText}
        </Text>
      </View>

      <View style={styles.rowsWrap}>
        {rows.map((row) => {
          const isChecked = selectedIds.includes(row.id);
          const isRemove = row.kind === 'remove';
          const rowBg = isRemove
            ? isDark
              ? 'rgba(239, 68, 68, 0.14)'
              : 'rgba(220, 38, 38, 0.08)'
            : isDark
              ? 'rgba(34, 197, 94, 0.14)'
              : 'rgba(22, 163, 74, 0.08)';
          const rowBorder = isRemove
            ? isDark
              ? 'rgba(248, 113, 113, 0.28)'
              : 'rgba(220, 38, 38, 0.22)'
            : isDark
              ? 'rgba(74, 222, 128, 0.28)'
              : 'rgba(22, 163, 74, 0.22)';

          return (
            <Pressable
              key={row.id}
              onPress={() => toggleRow(row.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isChecked }}
              style={({ pressed }) => [
                styles.diffRow,
                {
                  backgroundColor: isChecked ? rowBg : colors.surfaceSecondary,
                  borderColor: isChecked ? rowBorder : colors.borderSubtle,
                  opacity: isChecked ? 1 : 0.58,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    backgroundColor: isChecked
                      ? isRemove
                        ? colors.danger
                        : colors.success
                      : 'transparent',
                    borderColor: isChecked
                      ? isRemove
                        ? colors.danger
                        : colors.success
                      : colors.borderActive,
                  },
                ]}
              >
                {isChecked ? <Check size={11} color="#FFFFFF" strokeWidth={3} /> : null}
              </View>

              <View style={styles.kindIcon}>
                {isRemove ? (
                  <Minus size={12.5} color={colors.danger} strokeWidth={2.6} />
                ) : (
                  <Plus size={12.5} color={colors.success} strokeWidth={2.6} />
                )}
              </View>

              <View style={styles.rowTextCol}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.rowLabel,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                    isRemove && styles.strikeText,
                  ]}
                >
                  {row.label}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.rowDetail,
                    { fontFamily: fonts.regular, color: colors.textSecondary },
                  ]}
                >
                  {row.detail}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {applied ? (
        <View style={styles.appliedRow}>
          <CheckCircle2 size={15} color={colors.success} strokeWidth={2.2} />
          <Text
            style={[
              styles.appliedText,
              { fontFamily: fonts.semiBold, color: colors.success },
            ]}
          >
            Applied {selectedIds.length} change{selectedIds.length === 1 ? '' : 's'}
          </Text>
        </View>
      ) : (
        <Pressable
          testID={`${testID}-apply-btn`}
          disabled={selectedIds.length === 0}
          onPress={async () => {
            await Promise.resolve(onApplyChanges(selectedIds));
            setApplied(true);
          }}
          style={({ pressed }) => [
            styles.applyBtn,
            {
              backgroundColor: colors.accentCyan,
              borderRadius: radii.pill,
              opacity: selectedIds.length === 0 ? 0.45 : 1,
            },
            webPointer,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Apply ${selectedIds.length} changes`}
        >
          <Text
            style={[
              styles.applyBtnText,
              { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
            ]}
          >
            Apply {selectedIds.length} change{selectedIds.length === 1 ? '' : 's'}
          </Text>
        </Pressable>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 11,
  },
  headerRow: {
    gap: 2,
  },
  title: {
    fontSize: 14.5,
    lineHeight: 19,
  },
  summaryText: {
    fontSize: 12,
    lineHeight: 16,
  },
  rowsWrap: {
    gap: 7,
  },
  diffRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderWidth: 1,
    borderRadius: 13,
    paddingVertical: 9,
    paddingHorizontal: 11,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kindIcon: {
    width: 16,
    alignItems: 'center',
  },
  rowTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  rowLabel: {
    fontSize: 13,
    lineHeight: 17,
  },
  strikeText: {
    textDecorationLine: 'line-through',
  },
  rowDetail: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  applyBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  applyBtnText: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  appliedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 4,
  },
  appliedText: {
    fontSize: 13,
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
});
