import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {
  X,
  Check,
  Trash2,
  AlertTriangle,
  Zap,
  ArrowDown,
  ArrowUp,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import { Transaction, Bill, SubscriptionService } from '../../types';
import { NewTransactionInput, NewBillInput, NewSubscriptionInput } from '../../context/LifeOSContext';
import { formatCurrency } from '../../utils/financeUtils';

/**
 * 1. Transaction Add / Edit / Delete Modal
 */
interface TransactionEditorModalProps {
  visible: boolean;
  editingTx: Transaction | null;
  selectedMonthKey: string;
  onClose: () => void;
  onSaveNew: (input: NewTransactionInput) => void;
  onSaveEdit: (id: string, updates: Partial<Transaction>) => void;
  onDelete: (id: string) => void;
}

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

  const handleSave = () => {
    const parsedAmount = parseFloat(amountStr);
    if (!title.trim()) {
      setErrorMsg('Please enter a merchant or transaction title.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid positive amount.');
      return;
    }

    const catMeta =
      TX_CATEGORIES.find((c) => c.label === category) || TX_CATEGORIES[0];

    if (editingTx) {
      onSaveEdit(editingTx.id, {
        title: title.trim(),
        merchant: title.trim(),
        amount: Number(parsedAmount.toFixed(2)),
        transactionType,
        category,
        date: dateLabel.trim() || 'Today',
        iconName:
          transactionType === 'credit' ? 'salary' : catMeta.iconName,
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
        iconName:
          transactionType === 'credit' ? 'salary' : catMeta.iconName,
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
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View>
              <Text style={styles.overline}>
                {editingTx ? 'EDIT LEDGER ENTRY' : 'NEW LEDGER ENTRY'}
              </Text>
              <Text style={styles.sheetTitle}>
                {editingTx ? 'Update Transaction' : 'Record Transaction'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close transaction editor"
              hitSlop={8}
            >
              <X size={18} color={Colors.onSurfaceVariant} strokeWidth={2.2} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
          >
            {errorMsg ? (
              <View style={styles.errorBanner} accessibilityRole="alert">
                <AlertTriangle size={15} color="#93000A" strokeWidth={2} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* Type Toggle: Expense (Debit) vs Income (Credit) */}
            <Text style={styles.fieldLabel}>TRANSACTION TYPE</Text>
            <View style={styles.typeRow}>
              <Pressable
                onPress={() => setTransactionType('debit')}
                style={[
                  styles.typePill,
                  transactionType === 'debit' && styles.typePillActive,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: transactionType === 'debit' }}
                accessibilityLabel="Expense debit"
              >
                <ArrowUp
                  size={14}
                  color={transactionType === 'debit' ? '#FFFFFF' : Colors.onSurfaceVariant}
                  strokeWidth={2.2}
                />
                <Text
                  style={[
                    styles.typePillText,
                    transactionType === 'debit' && styles.typePillTextActive,
                  ]}
                >
                  Expense (Debit)
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setTransactionType('credit');
                  setCategory('Direct Deposit');
                }}
                style={[
                  styles.typePill,
                  transactionType === 'credit' && styles.typePillActive,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: transactionType === 'credit' }}
                accessibilityLabel="Income credit"
              >
                <ArrowDown
                  size={14}
                  color={transactionType === 'credit' ? '#FFFFFF' : Colors.primary}
                  strokeWidth={2.2}
                />
                <Text
                  style={[
                    styles.typePillText,
                    transactionType === 'credit' && styles.typePillTextActive,
                  ]}
                >
                  Income (Credit)
                </Text>
              </Pressable>
            </View>

            <Text style={styles.fieldLabel}>MERCHANT OR DESCRIPTION</Text>
            <TextInput
              value={title}
              onChangeText={(v) => {
                setTitle(v);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="e.g. Whole Foods Market"
              placeholderTextColor={Colors.outline}
              style={styles.textInput}
            />

            <Text style={styles.fieldLabel}>AMOUNT (USD)</Text>
            <TextInput
              value={amountStr}
              onChangeText={(v) => {
                setAmountStr(v);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="e.g. 42.50"
              placeholderTextColor={Colors.outline}
              keyboardType="decimal-pad"
              style={styles.textInput}
            />

            <Text style={styles.fieldLabel}>CATEGORY</Text>
            <View style={styles.chipsWrap}>
              {TX_CATEGORIES.map((c) => {
                const active = category === c.label;
                return (
                  <Pressable
                    key={c.label}
                    onPress={() => setCategory(c.label)}
                    style={[styles.chip, active && styles.chipActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Category: ${c.label}`}
                    hitSlop={6}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        active && styles.chipTextActive,
                      ]}
                    >
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <View style={styles.footerRow}>
            {editingTx ? (
              <Pressable
                onPress={handleDelete}
                style={[
                  styles.deleteBtn,
                  confirmingDelete && styles.deleteBtnConfirm,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  confirmingDelete ? 'Confirm delete transaction' : 'Delete transaction'
                }
                hitSlop={8}
              >
                <Trash2
                  size={15}
                  color={confirmingDelete ? '#FFFFFF' : '#93000A'}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    styles.deleteBtnText,
                    confirmingDelete && styles.deleteBtnTextConfirm,
                  ]}
                >
                  {confirmingDelete ? 'Confirm Delete' : 'Delete'}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={onClose}
                style={styles.cancelBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel transaction editing"
                hitSlop={8}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
            )}

            <Pressable
              onPress={handleSave}
              style={styles.saveBtn}
              accessibilityRole="button"
              accessibilityLabel={editingTx ? 'Save transaction changes' : 'Record transaction'}
              hitSlop={8}
            >
              <Check size={16} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.saveBtnText}>
                {editingTx ? 'Save Changes' : 'Add Transaction'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

/**
 * 2. Bill Review, Payment Confirmation, Edit & Create Modal
 */
interface BillEditorModalProps {
  visible: boolean;
  editingBill: Bill | null;
  onClose: () => void;
  onSaveNew: (input: NewBillInput) => void;
  onSaveEdit: (id: string, updates: Partial<Bill>) => void;
  onDelete: (id: string) => void;
  onPayBill: (id: string) => void;
}

export const BillEditorModal: React.FC<BillEditorModalProps> = ({
  visible,
  editingBill,
  onClose,
  onSaveNew,
  onSaveEdit,
  onDelete,
  onPayBill,
}) => {
  const [merchant, setMerchant] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [category, setCategory] = useState<Bill['category']>('utilities');
  const [isAutoPay, setIsAutoPay] = useState(false);
  const [confirmingPay, setConfirmingPay] = useState(false);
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
    setConfirmingPay(false);
    setConfirmingDelete(false);
    setErrorMsg('');
  }, [editingBill, visible]);

  const handleSave = () => {
    const parsedAmount = parseFloat(amountStr);
    if (!merchant.trim()) {
      setErrorMsg('Please enter a bill merchant name.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid positive bill amount.');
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
            : 'fitness',
      });
    }
    onClose();
  };

  const handlePayPress = () => {
    if (!editingBill || editingBill.isPaid) return;
    if (!confirmingPay) {
      setConfirmingPay(true);
      return;
    }
    onPayBill(editingBill.id);
    onClose();
  };

  const handleDeletePress = () => {
    if (!editingBill) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    onDelete(editingBill.id);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View>
              <Text style={styles.overline}>
                {editingBill ? 'BILL COMMITMENT REVIEW' : 'NEW UPCOMING BILL'}
              </Text>
              <Text style={styles.sheetTitle}>
                {editingBill ? editingBill.merchant : 'Schedule Bill'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close bill editor"
              hitSlop={8}
            >
              <X size={18} color={Colors.onSurfaceVariant} strokeWidth={2.2} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
          >
            {errorMsg ? (
              <View style={styles.errorBanner} accessibilityRole="alert">
                <AlertTriangle size={15} color="#93000A" strokeWidth={2} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* Payment Action Card for existing unpaid bills */}
            {editingBill && !editingBill.isPaid && (
              <View style={styles.payActionBanner}>
                <View style={styles.payBannerTextCol}>
                  <Text style={styles.payBannerTitle}>
                    {confirmingPay
                      ? `Confirm payment of ${formatCurrency(editingBill.amount)}?`
                      : `Ready to settle ${formatCurrency(editingBill.amount)}`}
                  </Text>
                  <Text style={styles.payBannerSubtitle}>
                    {confirmingPay
                      ? 'This marks the bill as Paid and records a single debit entry in your October ledger.'
                      : editingBill.dueDate}
                  </Text>
                </View>

                <Pressable
                  onPress={handlePayPress}
                  style={styles.payNowButton}
                  accessibilityRole="button"
                  accessibilityLabel={confirmingPay ? 'Confirm bill payment' : 'Pay bill now'}
                  hitSlop={8}
                >
                  <Zap size={14} color="#FFFFFF" strokeWidth={2.2} />
                  <Text style={styles.payNowButtonText}>
                    {confirmingPay ? 'Confirm Pay' : 'Pay Bill'}
                  </Text>
                </Pressable>
              </View>
            )}

            <Text style={styles.fieldLabel}>MERCHANT NAME</Text>
            <TextInput
              value={merchant}
              onChangeText={setMerchant}
              placeholder="e.g. Nordic Clean Energy"
              placeholderTextColor={Colors.outline}
              style={styles.textInput}
            />

            <Text style={styles.fieldLabel}>AMOUNT (USD)</Text>
            <TextInput
              value={amountStr}
              onChangeText={setAmountStr}
              placeholder="e.g. 128.40"
              placeholderTextColor={Colors.outline}
              keyboardType="decimal-pad"
              style={styles.textInput}
            />

            <Text style={styles.fieldLabel}>DUE DATE LABEL</Text>
            <TextInput
              value={dueDate}
              onChangeText={setDueDate}
              placeholder="e.g. Due Oct 28"
              placeholderTextColor={Colors.outline}
              style={styles.textInput}
            />
          </ScrollView>

          <View style={styles.footerRow}>
            {editingBill ? (
              <Pressable
                onPress={handleDeletePress}
                style={[
                  styles.deleteBtn,
                  confirmingDelete && styles.deleteBtnConfirm,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  confirmingDelete ? 'Confirm delete bill' : 'Delete bill'
                }
                hitSlop={8}
              >
                <Trash2
                  size={15}
                  color={confirmingDelete ? '#FFFFFF' : '#93000A'}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    styles.deleteBtnText,
                    confirmingDelete && styles.deleteBtnTextConfirm,
                  ]}
                >
                  {confirmingDelete ? 'Confirm Delete' : 'Delete'}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={onClose}
                style={styles.cancelBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel bill editing"
                hitSlop={8}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
            )}

            <Pressable
              onPress={handleSave}
              style={styles.saveBtn}
              accessibilityRole="button"
              accessibilityLabel={editingBill ? 'Save bill changes' : 'Add bill'}
              hitSlop={8}
            >
              <Check size={16} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.saveBtnText}>
                {editingBill ? 'Save Bill' : 'Add Bill'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

/**
 * 3. Monthly Budget Target Editor Modal (supports testing $3,800, $2,000 over-budget, or $0 zero-budget edge cases)
 */
interface BudgetTargetModalProps {
  visible: boolean;
  currentBudget: number;
  onClose: () => void;
  onSaveBudget: (newBudget: number) => void;
}

export const BudgetTargetModal: React.FC<BudgetTargetModalProps> = ({
  visible,
  currentBudget,
  onClose,
  onSaveBudget,
}) => {
  const [budgetStr, setBudgetStr] = useState(String(currentBudget));

  useEffect(() => {
    setBudgetStr(String(currentBudget));
  }, [currentBudget, visible]);

  const handleApply = () => {
    const parsed = parseFloat(budgetStr);
    onSaveBudget(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View>
              <Text style={styles.overline}>MONTHLY SPEND TARGET</Text>
              <Text style={styles.sheetTitle}>Adjust Budget Limit</Text>
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close budget modal"
              hitSlop={8}
            >
              <X size={18} color={Colors.onSurfaceVariant} strokeWidth={2.2} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.fieldLabel}>MONTHLY TARGET (USD)</Text>
            <TextInput
              value={budgetStr}
              onChangeText={setBudgetStr}
              keyboardType="decimal-pad"
              style={styles.textInput}
            />

            <View style={[styles.chipsWrap, { marginTop: 16 }]}>
              {[3800, 3000, 2000, 0].map((preset) => (
                <Pressable
                  key={preset}
                  onPress={() => setBudgetStr(String(preset))}
                  style={[
                    styles.chip,
                    parseFloat(budgetStr) === preset && styles.chipActive,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: parseFloat(budgetStr) === preset }}
                  accessibilityLabel={`Preset $${preset}`}
                  hitSlop={6}
                >
                  <Text
                    style={[
                      styles.chipText,
                      parseFloat(budgetStr) === preset && styles.chipTextActive,
                    ]}
                  >
                    {formatCurrency(preset, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 0,
                    })}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>

          <View style={styles.footerRow}>
            <Pressable
              onPress={onClose}
              style={styles.cancelBtn}
              accessibilityRole="button"
              accessibilityLabel="Cancel budget adjustment"
              hitSlop={8}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={handleApply}
              style={styles.saveBtn}
              accessibilityRole="button"
              accessibilityLabel="Update monthly budget target"
              hitSlop={8}
            >
              <Check size={16} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.saveBtnText}>Update Target</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

/**
 * 4. Subscription Management Modal (Add, Edit, Pause/Resume, Delete)
 */
export interface SubscriptionEditorModalProps {
  visible: boolean;
  editingSub: SubscriptionService | null;
  onClose: () => void;
  onSaveNew: (input: NewSubscriptionInput) => void;
  onSaveEdit: (id: string, updates: Partial<SubscriptionService>) => void;
  onDelete: (id: string) => void;
  onToggleStatus: (id: string) => void;
}

const SUB_ICON_OPTIONS: Array<{ label: string; iconType: SubscriptionService['iconType'] }> = [
  { label: 'Audio', iconType: 'audio' },
  { label: 'Streaming', iconType: 'movie' },
  { label: 'AI & Bot', iconType: 'bot' },
  { label: 'Cloud Storage', iconType: 'cloud' },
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

  const handleDelete = () => {
    if (!editingSub) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    onDelete(editingSub.id);
    onClose();
  };

  const handleToggle = () => {
    if (editingSub) {
      onToggleStatus(editingSub.id);
      setIsActive((prev) => !prev);
    } else {
      setIsActive((prev) => !prev);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View>
              <Text style={styles.overline}>
                {editingSub ? 'MANAGE SUBSCRIPTION' : 'ADD RECURRING SERVICE'}
              </Text>
              <Text style={styles.sheetTitle}>
                {editingSub ? editingSub.name : 'New Subscription'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close subscription editor"
              hitSlop={8}
            >
              <X size={18} color={Colors.onSurfaceVariant} strokeWidth={2.2} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
          >
            {errorMsg ? (
              <View style={styles.errorBanner} accessibilityRole="alert">
                <AlertTriangle size={15} color="#93000A" strokeWidth={2} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* Service Name */}
            <Text style={styles.fieldLabel}>SERVICE NAME</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="e.g. Spotify, Notion, Figma"
              placeholderTextColor={Colors.outline}
              style={styles.textInput}
            />

            {/* Cost & Cycle Row */}
            <View style={styles.typeRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>MONTHLY COST ($)</Text>
                <TextInput
                  value={costStr}
                  onChangeText={setCostStr}
                  placeholder="12.99"
                  placeholderTextColor={Colors.outline}
                  keyboardType="decimal-pad"
                  style={styles.textInput}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>CYCLE</Text>
                <View style={styles.typeRow}>
                  <Pressable
                    onPress={() => setCycleInterval('monthly')}
                    style={[
                      styles.typePill,
                      cycleInterval === 'monthly' && styles.typePillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.typePillText,
                        cycleInterval === 'monthly' && styles.typePillTextActive,
                      ]}
                    >
                      Monthly
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setCycleInterval('yearly')}
                    style={[
                      styles.typePill,
                      cycleInterval === 'yearly' && styles.typePillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.typePillText,
                        cycleInterval === 'yearly' && styles.typePillTextActive,
                      ]}
                    >
                      Yearly
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>

            {/* Status: Active vs Paused */}
            <Text style={styles.fieldLabel}>SUBSCRIPTION STATUS</Text>
            <View style={styles.typeRow}>
              <Pressable
                onPress={() => setIsActive(true)}
                style={[styles.typePill, isActive && styles.typePillActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel="Active recurring subscription"
                hitSlop={6}
              >
                <Text style={[styles.typePillText, isActive && styles.typePillTextActive]}>
                  Active (Recurring)
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setIsActive(false)}
                style={[styles.typePill, !isActive && styles.typePillActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: !isActive }}
                accessibilityLabel="Paused subscription"
                hitSlop={6}
              >
                <Text style={[styles.typePillText, !isActive && styles.typePillTextActive]}>
                  Paused (Excluded)
                </Text>
              </Pressable>
            </View>

            {/* Icon Category */}
            <Text style={styles.fieldLabel}>ICON TYPE</Text>
            <View style={styles.chipsWrap}>
              {SUB_ICON_OPTIONS.map((opt) => (
                <Pressable
                  key={opt.iconType}
                  onPress={() => setIconType(opt.iconType)}
                  style={[
                    styles.chip,
                    iconType === opt.iconType && styles.chipActive,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: iconType === opt.iconType }}
                  accessibilityLabel={`Icon type: ${opt.label}`}
                  hitSlop={6}
                >
                  <Text
                    style={[
                      styles.chipText,
                      iconType === opt.iconType && styles.chipTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>

          <View style={styles.footerRow}>
            {editingSub ? (
              <Pressable
                onPress={handleDelete}
                style={[styles.deleteBtn, confirmingDelete && styles.deleteBtnConfirm]}
                accessibilityRole="button"
                accessibilityLabel={
                  confirmingDelete ? 'Confirm delete subscription' : 'Delete subscription'
                }
                hitSlop={8}
              >
                <Trash2
                  size={15}
                  color={confirmingDelete ? '#FFFFFF' : '#93000A'}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    styles.deleteBtnText,
                    confirmingDelete && styles.deleteBtnTextConfirm,
                  ]}
                >
                  {confirmingDelete ? 'Confirm' : 'Delete'}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={onClose}
                style={styles.cancelBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel subscription editing"
                hitSlop={8}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
            )}

            <Pressable
              onPress={handleSave}
              style={styles.saveBtn}
              accessibilityRole="button"
              accessibilityLabel={editingSub ? 'Save subscription changes' : 'Add subscription'}
              hitSlop={8}
            >
              <Check size={16} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.saveBtnText}>
                {editingSub ? 'Save Subscription' : 'Add Subscription'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(24, 28, 35, 0.42)',
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 34,
    minHeight: '72%',
    maxHeight: '92%',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.3)',
  },
  bodyScroll: {
    flexGrow: 1,
    flexShrink: 1,
  },
  bodyContent: {
    paddingTop: 6,
    paddingBottom: 28,
    gap: 4,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  overline: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    letterSpacing: 1.0,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  sheetTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 20,
    color: Colors.onSurface,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFDAD6',
    padding: 12,
    borderRadius: 10,
    marginBottom: 14,
  },
  errorText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: '#93000A',
    flex: 1,
  },
  fieldLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: Colors.secondary,
    marginTop: 18,
    marginBottom: 8,
  },
  typeRow: {
    flexDirection: 'row',
    gap: 12,
  },
  typePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerLow,
  },
  typePillActive: {
    backgroundColor: Colors.primary,
  },
  typePillText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: Colors.onSurface,
  },
  typePillTextActive: {
    fontFamily: FontFamily.semiBold,
    color: '#FFFFFF',
  },
  textInput: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontFamily: FontFamily.medium,
    fontSize: 14,
    color: Colors.onSurface,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.35)',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerLow,
  },
  chipActive: {
    backgroundColor: Colors.secondaryContainer,
  },
  chipText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: Colors.onSurfaceVariant,
  },
  chipTextActive: {
    fontFamily: FontFamily.semiBold,
    color: Colors.onSurface,
  },
  payActionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 16,
    borderRadius: 14,
    backgroundColor: Colors.secondaryContainer,
    marginBottom: 14,
  },
  payBannerTextCol: {
    flex: 1,
  },
  payBannerTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: Colors.onSurface,
  },
  payBannerSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 11,
    color: Colors.onSecondaryContainer,
    marginTop: 2,
  },
  payNowButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
  },
  payNowButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceContainerLow,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerLow,
  },
  cancelBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: Colors.secondary,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#FFDAD6',
  },
  deleteBtnConfirm: {
    backgroundColor: Colors.error,
  },
  deleteBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: '#93000A',
  },
  deleteBtnTextConfirm: {
    color: '#FFFFFF',
  },
  saveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  saveBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
});
