import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import {
  AlertTriangle,
  Check,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
  Zap,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import {
  NewBillInput,
  NewSubscriptionInput,
  NewTransactionInput,
} from '../../context/LifeOSContext';
import { Bill, SubscriptionService, Transaction } from '../../types';
import { formatCurrency } from '../../utils/financeUtils';
import { SlidingSegmentedControl } from '../ui/MotionPrimitives';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Shared sculpted 26px Apple Studio modal shell for Finance modals.
 */
interface AppleModalShellProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  testID?: string;
  onClose: () => void;
  footer: React.ReactNode;
  children: React.ReactNode;
}

const AppleModalShell: React.FC<AppleModalShellProps> = ({
  visible,
  title,
  subtitle,
  testID,
  onClose,
  footer,
  children,
}) => {
  const { colors, fonts, radii, shadows, isDark, prefersReducedMotion } = useTheme();
  const sheetAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (!visible || !HAS_ANIMATED || !sheetAnim.current) return;
    if (prefersReducedMotion) {
      sheetAnim.current.setValue(1);
      return;
    }
    sheetAnim.current.setValue(0);
    Animated.spring(sheetAnim.current, {
      toValue: 1,
      stiffness: 260,
      damping: 24,
      mass: 0.85,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [visible, prefersReducedMotion]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const inner = (
    <View
      testID={testID}
      style={[
        styles.sheet,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.card,
        },
      ]}
    >
      <View style={styles.header}>
        <View>
          <Text
            style={[
              styles.headerTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[
                styles.headerSub,
                { fontFamily: fonts.regular, color: colors.textMuted },
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        <Pressable
          onPress={onClose}
          style={({ pressed }) => [
            styles.closeBtn,
            { backgroundColor: colors.surfaceSecondary },
            webPointer,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Close modal"
          hitSlop={10}
        >
          <X size={17} color={colors.textSecondary} strokeWidth={2.2} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.bodyScroll}
        contentContainerStyle={styles.formContent}
      >
        {children}
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: colors.borderSubtle }]}>
        {footer}
      </View>
    </View>
  );

  const animated =
    HAS_ANIMATED && sheetAnim.current && !prefersReducedMotion ? (
      <Animated.View
        style={[
          styles.sheetMotionWrap,
          {
            opacity: sheetAnim.current,
            transform: [
              {
                translateY: sheetAnim.current.interpolate({
                  inputRange: [0, 1],
                  outputRange: [24, 0],
                }),
              },
              {
                scale: sheetAnim.current.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.96, 1],
                }),
              },
            ],
          },
        ]}
      >
        {inner}
      </Animated.View>
    ) : (
      <View style={styles.sheetMotionWrap}>{inner}</View>
    );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[
          styles.backdrop,
          { backgroundColor: isDark ? 'rgba(0, 0, 0, 0.62)' : 'rgba(17, 18, 20, 0.36)' },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {animated}
      </KeyboardAvoidingView>
    </Modal>
  );
};

/* ============================================================================
 * 1. Transaction Add / Edit / Delete Modal
 * ============================================================================ */
interface TransactionEditorModalProps {
  visible: boolean;
  editingTx: Transaction | null;
  selectedMonthKey: string;
  onClose: () => void;
  onSaveNew: (input: NewTransactionInput) => void;
  onSaveEdit: (id: string, updates: Partial<Transaction>) => void;
  onDelete: (id: string) => void;
}

const TX_TYPES = [
  { key: 'debit' as const, label: 'Expense' },
  { key: 'credit' as const, label: 'Income' },
];

const TX_CATEGORIES = [
  { label: 'Groceries', iconName: 'cart' as const },
  { label: 'Dining', iconName: 'coffee' as const },
  { label: 'Transport', iconName: 'car' as const },
  { label: 'Utilities', iconName: 'bolt' as const },
  { label: 'Housing', iconName: 'home' as const },
  { label: 'Direct Deposit', iconName: 'salary' as const },
];

export const TransactionEditorModal: React.FC<TransactionEditorModalProps> = ({
  visible,
  editingTx,
  selectedMonthKey,
  onClose,
  onSaveNew,
  onSaveEdit,
  onDelete,
}) => {
  const { colors, fonts, radii, isDark } = useTheme();
  const [title, setTitle] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [transactionType, setTransactionType] = useState<'debit' | 'credit'>('debit');
  const [category, setCategory] = useState('Groceries');
  const [dateLabel, setDateLabel] = useState('Today, Just now');
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (editingTx) {
      setTitle(editingTx.title);
      setAmountStr(String(editingTx.amount));
      setTransactionType(editingTx.transactionType);
      setCategory(editingTx.category);
      setDateLabel(editingTx.date);
    } else {
      setTitle('');
      setAmountStr('');
      setTransactionType('debit');
      setCategory('Groceries');
      setDateLabel('Today, Just now');
    }
    setErrorMsg('');
    setConfirmingDelete(false);
  }, [editingTx, visible]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;
  const dangerTint = isDark ? 'rgba(248, 113, 113, 0.14)' : 'rgba(220, 38, 38, 0.08)';

  const handleSave = () => {
    const parsedAmount = parseFloat(amountStr);
    if (!title.trim()) {
      setErrorMsg('Please enter a merchant or title.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid positive amount.');
      return;
    }

    const catMeta = TX_CATEGORIES.find((c) => c.label === category) || TX_CATEGORIES[0];

    if (editingTx) {
      onSaveEdit(editingTx.id, {
        title: title.trim(),
        merchant: title.trim(),
        amount: Number(parsedAmount.toFixed(2)),
        transactionType,
        category,
        date: dateLabel.trim() || 'Today',
        iconName: transactionType === 'credit' ? 'salary' : catMeta.iconName,
        badgeLabel: transactionType === 'credit' ? 'Salary' : undefined,
      });
    } else {
      onSaveNew({
        title: title.trim(),
        merchant: title.trim(),
        amount: Number(parsedAmount.toFixed(2)),
        transactionType,
        category,
        date: dateLabel.trim() || 'Today, Just now',
        monthKey: selectedMonthKey,
        weekBucket: 4,
        iconName: transactionType === 'credit' ? 'salary' : catMeta.iconName,
        isToday: selectedMonthKey === '2024-10',
      });
    }
    onClose();
  };

  const handleDelete = () => {
    if (!editingTx) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    onDelete(editingTx.id);
    onClose();
  };

  return (
    <AppleModalShell
      visible={visible}
      testID="finance-tx-modal-sheet"
      title={editingTx ? 'Edit transaction' : 'New transaction'}
      onClose={onClose}
      footer={
        <>
          {editingTx ? (
            <Pressable
              onPress={handleDelete}
              style={({ pressed }) => [
                styles.deleteBtn,
                {
                  borderRadius: radii.pill,
                  backgroundColor: confirmingDelete ? colors.danger : dangerTint,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={confirmingDelete ? 'Confirm delete transaction' : 'Delete transaction'}
            >
              <Trash2 size={15} color={confirmingDelete ? '#FFFFFF' : colors.danger} strokeWidth={2} />
              <Text
                style={[
                  styles.deleteText,
                  { fontFamily: fonts.semiBold, color: confirmingDelete ? '#FFFFFF' : colors.danger },
                ]}
              >
                {confirmingDelete ? 'Confirm' : 'Delete'}
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={handleSave}
            style={({ pressed }) => [
              styles.saveBtn,
              { borderRadius: radii.pill, backgroundColor: colors.accentCyan },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={editingTx ? 'Save transaction' : 'Add transaction'}
          >
            {!editingTx ? <Plus size={16} color={colors.onAccentCyan} strokeWidth={2.4} /> : null}
            <Text style={[styles.saveText, { fontFamily: fonts.semiBold, color: colors.onAccentCyan }]}>
              {editingTx ? 'Save changes' : 'Add transaction'}
            </Text>
          </Pressable>
        </>
      }
    >
      {errorMsg ? (
        <View style={[styles.alertBanner, { backgroundColor: dangerTint }]}>
          <AlertTriangle size={15} color={colors.danger} strokeWidth={2} />
          <Text style={[styles.alertText, { fontFamily: fonts.medium, color: colors.danger }]}>
            {errorMsg}
          </Text>
        </View>
      ) : null}

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>Type</Text>
        <SlidingSegmentedControl
          options={TX_TYPES}
          value={transactionType}
          onChange={setTransactionType}
          style={styles.fullWidthSeg}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Merchant or title
        </Text>
        <TextInput
          value={title}
          onChangeText={(v) => {
            setTitle(v);
            if (errorMsg) setErrorMsg('');
          }}
          placeholder="e.g. Whole Foods Market"
          placeholderTextColor={colors.textMuted}
          style={[
            styles.textInput,
            { backgroundColor: colors.surfaceSecondary, color: colors.textPrimary, fontFamily: fonts.regular },
          ]}
        />
      </View>

      <View style={styles.twoColRow}>
        <View style={[styles.fieldGroup, { flex: 1 }]}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Amount ($)
          </Text>
          <TextInput
            value={amountStr}
            onChangeText={(v) => {
              setAmountStr(v);
              if (errorMsg) setErrorMsg('');
            }}
            placeholder="0.00"
            placeholderTextColor={colors.textMuted}
            keyboardType="decimal-pad"
            style={[
              styles.textInput,
              { backgroundColor: colors.surfaceSecondary, color: colors.textPrimary, fontFamily: fonts.regular },
            ]}
          />
        </View>

        <View style={[styles.fieldGroup, { flex: 1 }]}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Date label
          </Text>
          <TextInput
            value={dateLabel}
            onChangeText={setDateLabel}
            placeholder="Today"
            placeholderTextColor={colors.textMuted}
            style={[
              styles.textInput,
              { backgroundColor: colors.surfaceSecondary, color: colors.textPrimary, fontFamily: fonts.regular },
            ]}
          />
        </View>
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Category
        </Text>
        <View style={styles.chipRow}>
          {TX_CATEGORIES.map((c) => {
            const active = category === c.label;
            return (
              <Pressable
                key={c.label}
                onPress={() => setCategory(c.label)}
                style={[
                  styles.chip,
                  {
                    borderRadius: radii.pill,
                    backgroundColor: active ? colors.accentCyan : colors.surfaceSecondary,
                  },
                  webPointer,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      fontFamily: active ? fonts.semiBold : fonts.medium,
                      color: active ? colors.onAccentCyan : colors.textSecondary,
                    },
                  ]}
                >
                  {c.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </AppleModalShell>
  );
};

/* ============================================================================
 * 2. Bill Add / Edit / Pay / Delete Modal
 * ============================================================================ */
interface BillEditorModalProps {
  visible: boolean;
  editingBill: Bill | null;
  onClose: () => void;
  onSaveNew: (input: NewBillInput) => void;
  onSaveEdit: (id: string, updates: Partial<Bill>) => void;
  onDelete: (id: string) => void;
  onPayBill: (id: string) => void;
}

const BILL_CATEGORIES: readonly { key: Bill['category']; label: string }[] = [
  { key: 'utilities', label: 'Utilities' },
  { key: 'software', label: 'Software' },
  { key: 'fitness', label: 'Fitness' },
  { key: 'lifestyle', label: 'Lifestyle' },
];

export const BillEditorModal: React.FC<BillEditorModalProps> = ({
  visible,
  editingBill,
  onClose,
  onSaveNew,
  onSaveEdit,
  onDelete,
  onPayBill,
}) => {
  const { colors, fonts, radii, isDark } = useTheme();
  const [merchant, setMerchant] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [dueDate, setDueDate] = useState('Due Oct 31');
  const [category, setCategory] = useState<Bill['category']>('utilities');
  const [isAutoPay, setIsAutoPay] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (editingBill) {
      setMerchant(editingBill.merchant);
      setAmountStr(String(editingBill.amount));
      setDueDate(editingBill.dueDate);
      setCategory(editingBill.category);
      setIsAutoPay(Boolean(editingBill.isAutoPay));
    } else {
      setMerchant('');
      setAmountStr('');
      setDueDate('Due Oct 31');
      setCategory('utilities');
      setIsAutoPay(false);
    }
    setConfirmingDelete(false);
    setErrorMsg('');
  }, [editingBill, visible]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;
  const dangerTint = isDark ? 'rgba(248, 113, 113, 0.14)' : 'rgba(220, 38, 38, 0.08)';

  const handleSave = () => {
    const parsedAmount = parseFloat(amountStr);
    if (!merchant.trim()) {
      setErrorMsg('Please enter a bill merchant name.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid positive amount.');
      return;
    }

    if (editingBill) {
      onSaveEdit(editingBill.id, {
        merchant: merchant.trim(),
        amount: Number(parsedAmount.toFixed(2)),
        dueDate: dueDate.trim() || 'Due Oct 31',
        category,
        isAutoPay,
        paymentMethodLabel: isAutoPay ? 'Direct Debit' : 'Review',
      });
    } else {
      onSaveNew({
        merchant: merchant.trim(),
        amount: Number(parsedAmount.toFixed(2)),
        dueDate: dueDate.trim() || 'Due Oct 31',
        category,
        isAutoPay,
        paymentMethodLabel: isAutoPay ? 'Direct Debit' : 'Review',
        iconName:
          category === 'utilities'
            ? 'bolt'
            : category === 'software'
              ? 'brush'
              : 'home',
      });
    }
    onClose();
  };

  return (
    <AppleModalShell
      visible={visible}
      testID="finance-bill-modal-sheet"
      title={editingBill ? 'Edit bill' : 'New bill'}
      onClose={onClose}
      footer={
        <>
          {editingBill ? (
            <Pressable
              onPress={() => {
                if (!confirmingDelete) {
                  setConfirmingDelete(true);
                  return;
                }
                onDelete(editingBill.id);
                onClose();
              }}
              style={({ pressed }) => [
                styles.deleteBtn,
                {
                  borderRadius: radii.pill,
                  backgroundColor: confirmingDelete ? colors.danger : dangerTint,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={confirmingDelete ? 'Confirm delete bill' : 'Delete bill'}
            >
              <Trash2 size={15} color={confirmingDelete ? '#FFFFFF' : colors.danger} strokeWidth={2} />
              <Text
                style={[
                  styles.deleteText,
                  { fontFamily: fonts.semiBold, color: confirmingDelete ? '#FFFFFF' : colors.danger },
                ]}
              >
                {confirmingDelete ? 'Confirm' : 'Delete'}
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={handleSave}
            style={({ pressed }) => [
              styles.saveBtn,
              { borderRadius: radii.pill, backgroundColor: colors.accentCyan },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={editingBill ? 'Save bill' : 'Add bill'}
          >
            {!editingBill ? <Plus size={16} color={colors.onAccentCyan} strokeWidth={2.4} /> : null}
            <Text style={[styles.saveText, { fontFamily: fonts.semiBold, color: colors.onAccentCyan }]}>
              {editingBill ? 'Save changes' : 'Add bill'}
            </Text>
          </Pressable>
        </>
      }
    >
      {errorMsg ? (
        <View style={[styles.alertBanner, { backgroundColor: dangerTint }]}>
          <AlertTriangle size={15} color={colors.danger} strokeWidth={2} />
          <Text style={[styles.alertText, { fontFamily: fonts.medium, color: colors.danger }]}>
            {errorMsg}
          </Text>
        </View>
      ) : null}

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Merchant
        </Text>
        <TextInput
          value={merchant}
          onChangeText={(v) => {
            setMerchant(v);
            if (errorMsg) setErrorMsg('');
          }}
          placeholder="e.g. ConEdison Electric"
          placeholderTextColor={colors.textMuted}
          style={[
            styles.textInput,
            { backgroundColor: colors.surfaceSecondary, color: colors.textPrimary, fontFamily: fonts.regular },
          ]}
        />
      </View>

      <View style={styles.twoColRow}>
        <View style={[styles.fieldGroup, { flex: 1 }]}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Amount ($)
          </Text>
          <TextInput
            value={amountStr}
            onChangeText={(v) => {
              setAmountStr(v);
              if (errorMsg) setErrorMsg('');
            }}
            placeholder="0.00"
            placeholderTextColor={colors.textMuted}
            keyboardType="decimal-pad"
            style={[
              styles.textInput,
              { backgroundColor: colors.surfaceSecondary, color: colors.textPrimary, fontFamily: fonts.regular },
            ]}
          />
        </View>

        <View style={[styles.fieldGroup, { flex: 1 }]}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Due label
          </Text>
          <TextInput
            value={dueDate}
            onChangeText={setDueDate}
            placeholder="Due Oct 31"
            placeholderTextColor={colors.textMuted}
            style={[
              styles.textInput,
              { backgroundColor: colors.surfaceSecondary, color: colors.textPrimary, fontFamily: fonts.regular },
            ]}
          />
        </View>
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Category
        </Text>
        <SlidingSegmentedControl
          options={BILL_CATEGORIES}
          value={category}
          onChange={setCategory}
          style={styles.fullWidthSeg}
        />
      </View>

      <View style={styles.togglesRow}>
        <Pressable
          onPress={() => setIsAutoPay((p) => !p)}
          style={[
            styles.togglePill,
            {
              borderRadius: radii.pill,
              backgroundColor: isAutoPay ? colors.accentCyan : colors.surfaceSecondary,
            },
            webPointer,
          ]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isAutoPay }}
        >
          <Zap size={13.5} color={isAutoPay ? colors.onAccentCyan : colors.textSecondary} strokeWidth={2} />
          <Text
            style={[
              styles.toggleText,
              { fontFamily: fonts.medium, color: isAutoPay ? colors.onAccentCyan : colors.textSecondary },
            ]}
          >
            Auto-pay
          </Text>
        </Pressable>

        {editingBill && !editingBill.isPaid ? (
          <Pressable
            onPress={() => {
              onPayBill(editingBill.id);
              onClose();
            }}
            style={[
              styles.togglePill,
              { borderRadius: radii.pill, backgroundColor: colors.successTint },
              webPointer,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Mark bill as paid"
          >
            <Check size={14} color={colors.success} strokeWidth={2.4} />
            <Text style={[styles.toggleText, { fontFamily: fonts.semiBold, color: colors.success }]}>
              Mark paid
            </Text>
          </Pressable>
        ) : null}
      </View>
    </AppleModalShell>
  );
};

/* ============================================================================
 * 3. Monthly Budget Target Modal
 * ============================================================================ */
interface BudgetTargetModalProps {
  visible: boolean;
  currentBudget: number;
  onClose: () => void;
  onSaveBudget: (newLimit: number) => void;
}

const BUDGET_PRESETS = [2500, 3000, 3500, 4500];

export const BudgetTargetModal: React.FC<BudgetTargetModalProps> = ({
  visible,
  currentBudget,
  onClose,
  onSaveBudget,
}) => {
  const { colors, fonts, radii, isDark } = useTheme();
  const [budgetStr, setBudgetStr] = useState(String(currentBudget));
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setBudgetStr(String(currentBudget));
    setErrorMsg('');
  }, [currentBudget, visible]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;
  const dangerTint = isDark ? 'rgba(248, 113, 113, 0.14)' : 'rgba(220, 38, 38, 0.08)';

  const handleSave = () => {
    const parsed = parseFloat(budgetStr);
    if (!Number.isFinite(parsed) || parsed < 100) {
      setErrorMsg('Please enter a monthly budget of at least $100.');
      return;
    }
    onSaveBudget(Math.round(parsed));
    onClose();
  };

  return (
    <AppleModalShell
      visible={visible}
      testID="finance-budget-modal-sheet"
      title="Monthly budget"
      subtitle={`Current target: ${formatCurrency(currentBudget, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`}
      onClose={onClose}
      footer={
        <Pressable
          onPress={handleSave}
          style={({ pressed }) => [
            styles.saveBtn,
            { borderRadius: radii.pill, backgroundColor: colors.accentCyan },
            webPointer,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Save monthly budget"
        >
          <Text style={[styles.saveText, { fontFamily: fonts.semiBold, color: colors.onAccentCyan }]}>
            Save target
          </Text>
        </Pressable>
      }
    >
      {errorMsg ? (
        <View style={[styles.alertBanner, { backgroundColor: dangerTint }]}>
          <AlertTriangle size={15} color={colors.danger} strokeWidth={2} />
          <Text style={[styles.alertText, { fontFamily: fonts.medium, color: colors.danger }]}>
            {errorMsg}
          </Text>
        </View>
      ) : null}

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Target amount ($)
        </Text>
        <TextInput
          value={budgetStr}
          onChangeText={(v) => {
            setBudgetStr(v);
            if (errorMsg) setErrorMsg('');
          }}
          placeholder="3500"
          placeholderTextColor={colors.textMuted}
          keyboardType="numeric"
          style={[
            styles.textInput,
            { backgroundColor: colors.surfaceSecondary, color: colors.textPrimary, fontFamily: fonts.regular },
          ]}
        />
      </View>

      <View style={styles.chipRow}>
        {BUDGET_PRESETS.map((val) => {
          const active = Number(budgetStr) === val;
          return (
            <Pressable
              key={val}
              onPress={() => {
                setBudgetStr(String(val));
                setErrorMsg('');
              }}
              style={[
                styles.chip,
                {
                  borderRadius: radii.pill,
                  backgroundColor: active ? colors.accentCyan : colors.surfaceSecondary,
                },
                webPointer,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  {
                    fontFamily: active ? fonts.semiBold : fonts.medium,
                    color: active ? colors.onAccentCyan : colors.textSecondary,
                  },
                ]}
              >
                {formatCurrency(val, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </AppleModalShell>
  );
};

/* ============================================================================
 * 4. Subscription Management Modal
 * ============================================================================ */
export interface SubscriptionEditorModalProps {
  visible: boolean;
  editingSub: SubscriptionService | null;
  onClose: () => void;
  onSaveNew: (input: NewSubscriptionInput) => void;
  onSaveEdit: (id: string, updates: Partial<SubscriptionService>) => void;
  onDelete: (id: string) => void;
  onToggleStatus: (id: string) => void;
}

const CYCLE_OPTIONS = [
  { key: 'monthly' as const, label: 'Monthly' },
  { key: 'yearly' as const, label: 'Yearly' },
];

const SUB_ICON_OPTIONS: Array<{ label: string; iconType: SubscriptionService['iconType'] }> = [
  { label: 'Audio', iconType: 'audio' },
  { label: 'Streaming', iconType: 'movie' },
  { label: 'AI & Bot', iconType: 'bot' },
  { label: 'Cloud', iconType: 'cloud' },
];

export const SubscriptionEditorModal: React.FC<SubscriptionEditorModalProps> = ({
  visible,
  editingSub,
  onClose,
  onSaveNew,
  onSaveEdit,
  onDelete,
  onToggleStatus,
}) => {
  const { colors, fonts, radii, isDark } = useTheme();
  const [name, setName] = useState('');
  const [costStr, setCostStr] = useState('');
  const [cycleInterval, setCycleInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [iconType, setIconType] = useState<SubscriptionService['iconType']>('cloud');
  const [isActive, setIsActive] = useState(true);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (editingSub) {
      setName(editingSub.name);
      setCostStr(String(editingSub.monthlyCost));
      setCycleInterval(editingSub.cycleInterval || 'monthly');
      setIconType(editingSub.iconType || 'cloud');
      setIsActive(editingSub.isActive !== false);
    } else {
      setName('');
      setCostStr('');
      setCycleInterval('monthly');
      setIconType('cloud');
      setIsActive(true);
    }
    setConfirmingDelete(false);
    setErrorMsg('');
  }, [editingSub, visible]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;
  const dangerTint = isDark ? 'rgba(248, 113, 113, 0.14)' : 'rgba(220, 38, 38, 0.08)';

  const handleSave = () => {
    const parsedCost = parseFloat(costStr);
    if (!name.trim()) {
      setErrorMsg('Please enter a service name.');
      return;
    }
    if (!Number.isFinite(parsedCost) || parsedCost <= 0) {
      setErrorMsg('Please enter a valid positive monthly cost.');
      return;
    }

    const priceLabel =
      cycleInterval === 'yearly'
        ? `$${(parsedCost * 12).toFixed(2)}/yr ($${parsedCost.toFixed(2)}/mo)`
        : `$${parsedCost.toFixed(2)}/mo`;

    if (editingSub) {
      onSaveEdit(editingSub.id, {
        name: name.trim(),
        monthlyCost: Number(parsedCost.toFixed(2)),
        priceLabel,
        cycleInterval,
        iconType,
        isActive,
      });
    } else {
      onSaveNew({
        name: name.trim(),
        monthlyCost: Number(parsedCost.toFixed(2)),
        priceLabel,
        cycleInterval,
        iconType,
        isActive,
      });
    }
    onClose();
  };

  return (
    <AppleModalShell
      visible={visible}
      testID="finance-sub-modal-sheet"
      title={editingSub ? 'Edit subscription' : 'New subscription'}
      onClose={onClose}
      footer={
        <>
          {editingSub ? (
            <Pressable
              onPress={() => {
                if (!confirmingDelete) {
                  setConfirmingDelete(true);
                  return;
                }
                onDelete(editingSub.id);
                onClose();
              }}
              style={({ pressed }) => [
                styles.deleteBtn,
                {
                  borderRadius: radii.pill,
                  backgroundColor: confirmingDelete ? colors.danger : dangerTint,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={confirmingDelete ? 'Confirm delete subscription' : 'Delete subscription'}
            >
              <Trash2 size={15} color={confirmingDelete ? '#FFFFFF' : colors.danger} strokeWidth={2} />
              <Text
                style={[
                  styles.deleteText,
                  { fontFamily: fonts.semiBold, color: confirmingDelete ? '#FFFFFF' : colors.danger },
                ]}
              >
                {confirmingDelete ? 'Confirm' : 'Delete'}
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={handleSave}
            style={({ pressed }) => [
              styles.saveBtn,
              { borderRadius: radii.pill, backgroundColor: colors.accentCyan },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={editingSub ? 'Save subscription' : 'Add subscription'}
          >
            {!editingSub ? <Plus size={16} color={colors.onAccentCyan} strokeWidth={2.4} /> : null}
            <Text style={[styles.saveText, { fontFamily: fonts.semiBold, color: colors.onAccentCyan }]}>
              {editingSub ? 'Save changes' : 'Add subscription'}
            </Text>
          </Pressable>
        </>
      }
    >
      {errorMsg ? (
        <View style={[styles.alertBanner, { backgroundColor: dangerTint }]}>
          <AlertTriangle size={15} color={colors.danger} strokeWidth={2} />
          <Text style={[styles.alertText, { fontFamily: fonts.medium, color: colors.danger }]}>
            {errorMsg}
          </Text>
        </View>
      ) : null}

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Service name
        </Text>
        <TextInput
          value={name}
          onChangeText={(v) => {
            setName(v);
            if (errorMsg) setErrorMsg('');
          }}
          placeholder="e.g. Spotify Family"
          placeholderTextColor={colors.textMuted}
          style={[
            styles.textInput,
            { backgroundColor: colors.surfaceSecondary, color: colors.textPrimary, fontFamily: fonts.regular },
          ]}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Monthly cost ($)
        </Text>
        <TextInput
          value={costStr}
          onChangeText={(v) => {
            setCostStr(v);
            if (errorMsg) setErrorMsg('');
          }}
          placeholder="14.99"
          placeholderTextColor={colors.textMuted}
          keyboardType="decimal-pad"
          style={[
            styles.textInput,
            { backgroundColor: colors.surfaceSecondary, color: colors.textPrimary, fontFamily: fonts.regular },
          ]}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Billing cycle
        </Text>
        <SlidingSegmentedControl
          options={CYCLE_OPTIONS}
          value={cycleInterval}
          onChange={setCycleInterval}
          style={styles.fullWidthSeg}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Type
        </Text>
        <View style={styles.chipRow}>
          {SUB_ICON_OPTIONS.map((opt) => {
            const active = iconType === opt.iconType;
            return (
              <Pressable
                key={opt.iconType}
                onPress={() => setIconType(opt.iconType)}
                style={[
                  styles.chip,
                  {
                    borderRadius: radii.pill,
                    backgroundColor: active ? colors.accentCyan : colors.surfaceSecondary,
                  },
                  webPointer,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      fontFamily: active ? fonts.semiBold : fonts.medium,
                      color: active ? colors.onAccentCyan : colors.textSecondary,
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {editingSub ? (
        <Pressable
          onPress={() => {
            onToggleStatus(editingSub.id);
            setIsActive((p) => !p);
          }}
          style={[
            styles.togglePill,
            { borderRadius: radii.pill, backgroundColor: colors.surfaceSecondary },
            webPointer,
          ]}
        >
          {isActive ? (
            <Pause size={14} color={colors.textPrimary} strokeWidth={2} />
          ) : (
            <Play size={14} color={colors.success} strokeWidth={2} />
          )}
          <Text
            style={[
              styles.toggleText,
              { fontFamily: fonts.medium, color: isActive ? colors.textPrimary : colors.success },
            ]}
          >
            {isActive ? 'Pause subscription' : 'Resume subscription'}
          </Text>
        </Pressable>
      ) : null}
    </AppleModalShell>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  sheetMotionWrap: {
    width: '100%',
    maxWidth: 430,
    maxHeight: '90%',
  },
  sheet: {
    width: '100%',
    maxHeight: '100%',
    borderWidth: 1,
    padding: 22,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.3,
  },
  headerSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  formContent: {
    gap: 15,
    paddingBottom: 18,
  },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
  },
  alertText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
  },
  fieldGroup: {
    gap: 7,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
  },
  textInput: {
    height: 44,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  fullWidthSeg: {
    alignSelf: 'stretch',
    justifyContent: 'space-between',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipText: {
    fontSize: 12,
    lineHeight: 16,
  },
  togglesRow: {
    flexDirection: 'row',
    gap: 8,
  },
  togglePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  toggleText: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  deleteText: {
    fontSize: 13,
    lineHeight: 17,
  },
  saveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  saveText: {
    fontSize: 14,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.96 }],
  },
});
