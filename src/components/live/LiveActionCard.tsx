import React, { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  CreditCard,
  DollarSign,
  Edit3,
  Repeat,
  Send,
  Trash2,
  Zap,
} from 'lucide-react-native';
import { CopilotPendingActionState } from '../../types';

export interface LiveActionCardProps {
  action: CopilotPendingActionState;
  onConfirm: (actionId: string) => void;
  onCancel: (actionId: string) => void;
  onSaveEdit: (actionId: string, updates: Record<string, unknown>) => Promise<void>;
  onCopyDraft?: (text: string) => void;
  testID?: string;
}

const PRIORITY_OPTIONS = ['low', 'medium', 'high', 'urgent'] as const;

function getCategoryMeta(actionType: CopilotPendingActionState['actionType']): {
  label: string;
  Icon: React.ComponentType<{ size?: number; color?: string }>;
  accent: string;
} {
  switch (actionType) {
    case 'create_task':
      return { label: 'CREATE TASK', Icon: CheckSquare, accent: '#A78BFA' };
    case 'update_task':
      return { label: 'UPDATE TASK', Icon: Edit3, accent: '#C084FC' };
    case 'complete_task':
      return { label: 'COMPLETE TASK', Icon: CheckCircle2, accent: '#34D399' };
    case 'create_calendar_event':
      return { label: 'CALENDAR', Icon: Calendar, accent: '#818CF8' };
    case 'update_calendar_event':
      return { label: 'CALENDAR', Icon: Calendar, accent: '#818CF8' };
    case 'delete_calendar_event':
      return { label: 'CALENDAR', Icon: Trash2, accent: '#FB7185' };
    case 'draft_message':
      return { label: 'MESSAGE', Icon: Send, accent: '#A78BFA' };
    case 'create_finance_transaction':
      return { label: 'FINANCE', Icon: DollarSign, accent: '#34D399' };
    case 'create_finance_bill':
      return { label: 'BILL', Icon: CreditCard, accent: '#FBBF24' };
    case 'create_finance_subscription':
      return { label: 'SUBSCRIPTION', Icon: Repeat, accent: '#38BDF8' };
    default:
      return { label: 'ACTION', Icon: Zap, accent: '#A78BFA' };
  }
}

function getLifecyclePill(status: CopilotPendingActionState['status']): {
  label: string;
  bg: string;
  text: string;
} {
  switch (status) {
    case 'executed':
      return { label: 'COMPLETED', bg: 'rgba(16, 185, 129, 0.16)', text: '#34D399' };
    case 'confirming':
      return { label: 'EXECUTING', bg: 'rgba(124, 58, 237, 0.24)', text: '#C4B5FD' };
    case 'cancelling':
      return { label: 'CANCELLING', bg: 'rgba(148, 163, 184, 0.14)', text: '#94A3B8' };
    case 'cancelled':
      return { label: 'CANCELLED', bg: 'rgba(148, 163, 184, 0.12)', text: '#94A3B8' };
    case 'expired':
      return { label: 'EXPIRED', bg: 'rgba(245, 158, 11, 0.15)', text: '#FBBF24' };
    case 'error':
    case 'unavailable':
      return { label: 'FAILED', bg: 'rgba(244, 63, 94, 0.16)', text: '#FB7185' };
    default:
      return { label: 'PENDING', bg: 'rgba(139, 92, 246, 0.18)', text: '#C4B5FD' };
  }
}

/**
 * Isoline-style dark-obsidian inline interactive action card.
 * Supports in-place editing (PATCH /api/v1/ai/actions/{id}), independent
 * Confirm/Cancel/Retry execution, and Copy for approved message drafts.
 */
export const LiveActionCard: React.FC<LiveActionCardProps> = ({
  action,
  onConfirm,
  onCancel,
  onSaveEdit,
  onCopyDraft,
  testID,
}) => {
  const meta = getCategoryMeta(action.actionType);
  const pill = getLifecyclePill(action.status);

  const [isEditing, setIsEditing] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Editable draft state hydrated lazily when entering Edit mode
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editTimeSlot, setEditTimeSlot] = useState('');
  const [editPriority, setEditPriority] = useState<string>('medium');
  const [editStartTime, setEditStartTime] = useState('');
  const [editEndTime, setEditEndTime] = useState('');
  const [editRecipient, setEditRecipient] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('');

  const isFinanceAction =
    action.actionType === 'create_finance_transaction' ||
    action.actionType === 'create_finance_bill' ||
    action.actionType === 'create_finance_subscription';

  const canEdit =
    action.status === 'pending' &&
    (action.actionType === 'create_task' ||
      action.actionType === 'update_task' ||
      action.actionType === 'create_calendar_event' ||
      action.actionType === 'update_calendar_event' ||
      action.actionType === 'draft_message' ||
      isFinanceAction);

  const startEditing = () => {
    setEditError(null);
    if (action.actionType === 'create_task' && action.proposedTask) {
      setEditTitle(action.proposedTask.title || '');
      setEditDescription(action.proposedTask.description || '');
      setEditDueDate(
        action.proposedTask.due_date ? String(action.proposedTask.due_date).slice(0, 10) : ''
      );
      setEditTimeSlot(action.proposedTask.time_slot || '');
      setEditPriority(action.proposedTask.priority || 'medium');
    } else if (action.actionType === 'update_task' && action.proposedTaskUpdate) {
      const after = action.proposedTaskUpdate.after || {};
      setEditTitle(String(after.title || action.proposedTaskUpdate.title || ''));
      setEditDueDate(after.due_date ? String(after.due_date).slice(0, 10) : '');
      setEditTimeSlot(after.time_slot ? String(after.time_slot) : '');
      setEditPriority(String(after.priority || 'medium'));
    } else if (action.actionType === 'create_calendar_event' && action.proposedCalendarEvent) {
      setEditTitle(action.proposedCalendarEvent.title || '');
      setEditDueDate(action.proposedCalendarEvent.date || '');
      setEditStartTime(action.proposedCalendarEvent.start_time || '');
      setEditEndTime(action.proposedCalendarEvent.end_time || '');
    } else if (
      action.actionType === 'update_calendar_event' &&
      action.proposedCalendarEventUpdate
    ) {
      const after = action.proposedCalendarEventUpdate.after;
      setEditTitle(after.title || '');
      setEditDueDate(after.date || '');
      setEditStartTime(after.start_time || '');
      setEditEndTime(after.end_time || '');
    } else if (action.actionType === 'draft_message' && action.proposedDraftMessage) {
      setEditRecipient(action.proposedDraftMessage.recipient || '');
      setEditBody(action.proposedDraftMessage.body || '');
    } else if (
      action.actionType === 'create_finance_transaction' &&
      action.proposedFinanceTransaction
    ) {
      setEditTitle(String(action.proposedFinanceTransaction.title ?? ''));
      setEditAmount(String(action.proposedFinanceTransaction.amount ?? ''));
      setEditCategory(String(action.proposedFinanceTransaction.category ?? ''));
      setEditDueDate(String(action.proposedFinanceTransaction.date ?? ''));
    } else if (action.actionType === 'create_finance_bill' && action.proposedFinanceBill) {
      setEditTitle(String(action.proposedFinanceBill.merchant ?? ''));
      setEditAmount(String(action.proposedFinanceBill.amount ?? ''));
      setEditDueDate(String(action.proposedFinanceBill.due_date ?? ''));
    } else if (
      action.actionType === 'create_finance_subscription' &&
      action.proposedFinanceSubscription
    ) {
      setEditTitle(String(action.proposedFinanceSubscription.name ?? ''));
      setEditAmount(String(action.proposedFinanceSubscription.cost ?? ''));
      setEditDueDate(String(action.proposedFinanceSubscription.next_billing_date ?? ''));
    }
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    setEditError(null);
    const updates: Record<string, unknown> = {};
    if (action.actionType === 'create_task' || action.actionType === 'update_task') {
      if (!editTitle.trim()) {
        setEditError('Title is required.');
        return;
      }
      updates.title = editTitle.trim();
      if (action.actionType === 'create_task') {
        updates.description = editDescription.trim() || null;
      }
      if (editDueDate.trim()) updates.due_date = editDueDate.trim();
      if (editTimeSlot.trim()) updates.time_slot = editTimeSlot.trim();
      updates.priority = editPriority;
    } else if (
      action.actionType === 'create_calendar_event' ||
      action.actionType === 'update_calendar_event'
    ) {
      if (!editTitle.trim()) {
        setEditError('Event title is required.');
        return;
      }
      updates.title = editTitle.trim();
      if (editDueDate.trim()) updates.date = editDueDate.trim();
      if (editStartTime.trim()) updates.start_time = editStartTime.trim();
      if (editEndTime.trim()) updates.end_time = editEndTime.trim();
    } else if (action.actionType === 'draft_message') {
      if (!editRecipient.trim() || !editBody.trim()) {
        setEditError('Recipient and message body are required.');
        return;
      }
      updates.recipient = editRecipient.trim();
      updates.body = editBody.trim();
    } else if (action.actionType === 'create_finance_transaction') {
      const parsedAmount = Number(editAmount);
      if (!editTitle.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        setEditError('Valid title and positive amount are required.');
        return;
      }
      updates.title = editTitle.trim();
      updates.amount = parsedAmount;
      if (editCategory.trim()) updates.category = editCategory.trim();
      if (editDueDate.trim()) updates.date = editDueDate.trim();
    } else if (action.actionType === 'create_finance_bill') {
      const parsedAmount = Number(editAmount);
      if (!editTitle.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        setEditError('Valid merchant and positive amount are required.');
        return;
      }
      updates.merchant = editTitle.trim();
      updates.amount = parsedAmount;
      if (editDueDate.trim()) updates.due_date = editDueDate.trim();
    } else if (action.actionType === 'create_finance_subscription') {
      const parsedCost = Number(editAmount);
      if (!editTitle.trim() || !Number.isFinite(parsedCost) || parsedCost <= 0) {
        setEditError('Valid name and positive cost are required.');
        return;
      }
      updates.name = editTitle.trim();
      updates.cost = parsedCost;
      if (editDueDate.trim()) updates.next_billing_date = editDueDate.trim();
    }

    setIsSavingEdit(true);
    try {
      await onSaveEdit(action.actionId, updates);
      setIsEditing(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save edits.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleCopy = () => {
    const body = action.proposedDraftMessage?.body || '';
    if (!body) return;
    if (onCopyDraft) {
      onCopyDraft(body);
    } else if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(body).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const isBusy = action.status === 'confirming' || action.status === 'cancelling' || isSavingEdit;
  const isTerminal =
    action.status === 'executed' ||
    action.status === 'cancelled' ||
    action.status === 'expired';

  const confirmLabel =
    action.actionType === 'draft_message'
      ? 'Approve Draft'
      : action.actionType === 'delete_calendar_event'
      ? 'Delete'
      : action.actionType === 'complete_task'
      ? 'Complete'
      : 'Confirm';

  return (
    <View
      testID={testID || `live-action-card-${action.actionId}`}
      style={[
        styles.card,
        action.status === 'executed' && styles.cardExecuted,
        action.status === 'error' && styles.cardError,
      ]}
    >
      {/* Header row */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <meta.Icon size={14} color={meta.accent} />
          <Text style={[styles.categoryLabel, { color: meta.accent }]}>{meta.label}</Text>
        </View>
        <View style={[styles.statusPill, { backgroundColor: pill.bg }]}>
          {action.status === 'confirming' ? (
            <ActivityIndicator size="small" color={pill.text} style={{ marginRight: 5 }} />
          ) : null}
          <Text style={[styles.statusPillText, { color: pill.text }]}>{pill.label}</Text>
        </View>
      </View>

      {/* Body content or inline dark-obsidian editor */}
      {isEditing ? (
        <View style={styles.editContainer}>
          {action.actionType === 'draft_message' ? (
            <>
              <Text style={styles.fieldLabel}>Recipient</Text>
              <TextInput
                value={editRecipient}
                onChangeText={setEditRecipient}
                style={styles.input}
                placeholder="Recipient"
                placeholderTextColor="rgba(255,255,255,0.34)"
              />
              <Text style={styles.fieldLabel}>Message</Text>
              <TextInput
                value={editBody}
                onChangeText={setEditBody}
                style={[styles.input, styles.multilineInput]}
                multiline
                placeholder="Message body"
                placeholderTextColor="rgba(255,255,255,0.34)"
              />
            </>
          ) : isFinanceAction ? (
            <>
              <Text style={styles.fieldLabel}>
                {action.actionType === 'create_finance_bill'
                  ? 'Merchant'
                  : action.actionType === 'create_finance_subscription'
                  ? 'Service Name'
                  : 'Title'}
              </Text>
              <TextInput
                value={editTitle}
                onChangeText={setEditTitle}
                style={styles.input}
                placeholder="Name"
                placeholderTextColor="rgba(255,255,255,0.34)"
              />
              <View style={styles.rowInputs}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Amount</Text>
                  <TextInput
                    value={editAmount}
                    onChangeText={setEditAmount}
                    style={styles.input}
                    keyboardType="numeric"
                    placeholder="0.00"
                    placeholderTextColor="rgba(255,255,255,0.34)"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Date (YYYY-MM-DD)</Text>
                  <TextInput
                    value={editDueDate}
                    onChangeText={setEditDueDate}
                    style={styles.input}
                    placeholder="2026-12-31"
                    placeholderTextColor="rgba(255,255,255,0.34)"
                  />
                </View>
              </View>
              {action.actionType === 'create_finance_transaction' ? (
                <>
                  <Text style={styles.fieldLabel}>Category</Text>
                  <TextInput
                    value={editCategory}
                    onChangeText={setEditCategory}
                    style={styles.input}
                    placeholder="General"
                    placeholderTextColor="rgba(255,255,255,0.34)"
                  />
                </>
              ) : null}
            </>
          ) : (
            <>
              <Text style={styles.fieldLabel}>Title</Text>
              <TextInput
                value={editTitle}
                onChangeText={setEditTitle}
                style={styles.input}
                placeholder="Title"
                placeholderTextColor="rgba(255,255,255,0.34)"
              />
              {action.actionType === 'create_task' ? (
                <>
                  <Text style={styles.fieldLabel}>Description</Text>
                  <TextInput
                    value={editDescription}
                    onChangeText={setEditDescription}
                    style={styles.input}
                    placeholder="Optional notes"
                    placeholderTextColor="rgba(255,255,255,0.34)"
                  />
                </>
              ) : null}
              <View style={styles.rowInputs}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Date (YYYY-MM-DD)</Text>
                  <TextInput
                    value={editDueDate}
                    onChangeText={setEditDueDate}
                    style={styles.input}
                    placeholder="2026-12-31"
                    placeholderTextColor="rgba(255,255,255,0.34)"
                  />
                </View>
                {action.actionType === 'create_task' || action.actionType === 'update_task' ? (
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Time</Text>
                    <TextInput
                      value={editTimeSlot}
                      onChangeText={setEditTimeSlot}
                      style={styles.input}
                      placeholder="10:00 AM"
                      placeholderTextColor="rgba(255,255,255,0.34)"
                    />
                  </View>
                ) : (
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Start / End</Text>
                    <View style={styles.rowInputs}>
                      <TextInput
                        value={editStartTime}
                        onChangeText={setEditStartTime}
                        style={[styles.input, { flex: 1 }]}
                        placeholder="10:00 AM"
                        placeholderTextColor="rgba(255,255,255,0.34)"
                      />
                      <TextInput
                        value={editEndTime}
                        onChangeText={setEditEndTime}
                        style={[styles.input, { flex: 1 }]}
                        placeholder="11:00 AM"
                        placeholderTextColor="rgba(255,255,255,0.34)"
                      />
                    </View>
                  </View>
                )}
              </View>
              {action.actionType === 'create_task' || action.actionType === 'update_task' ? (
                <View style={styles.priorityRow}>
                  {PRIORITY_OPTIONS.map((p) => (
                    <Pressable
                      key={p}
                      onPress={() => setEditPriority(p)}
                      style={[
                        styles.priorityChip,
                        editPriority === p && styles.priorityChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.priorityChipText,
                          editPriority === p && styles.priorityChipTextActive,
                        ]}
                      >
                        {p.toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </>
          )}
          {editError ? <Text style={styles.errorText}>{editError}</Text> : null}
          <View style={styles.buttonRow}>
            <Pressable
              onPress={() => setIsEditing(false)}
              disabled={isSavingEdit}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>Discard</Text>
            </Pressable>
            <Pressable
              onPress={handleSaveEdit}
              disabled={isSavingEdit}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>
                {isSavingEdit ? 'Saving...' : 'Save Changes'}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.bodyContainer}>
          {action.actionType === 'create_task' && action.proposedTask ? (
            <>
              <Text style={styles.cardTitle}>{action.proposedTask.title}</Text>
              {action.proposedTask.description ? (
                <Text style={styles.cardSubtitle}>{action.proposedTask.description}</Text>
              ) : null}
              <View style={styles.metaRow}>
                {action.proposedTask.due_date ? (
                  <Text style={styles.metaTag}>
                    Date: {String(action.proposedTask.due_date).slice(0, 10)}
                  </Text>
                ) : null}
                {action.proposedTask.time_slot ? (
                  <Text style={styles.metaTag}>Time: {action.proposedTask.time_slot}</Text>
                ) : null}
                {action.proposedTask.priority ? (
                  <Text style={styles.metaTag}>
                    Priority: {action.proposedTask.priority.toUpperCase()}
                  </Text>
                ) : null}
              </View>
            </>
          ) : null}

          {action.actionType === 'update_task' && action.proposedTaskUpdate ? (
            <>
              <Text style={styles.cardTitle}>{action.proposedTaskUpdate.title}</Text>
              <View style={styles.diffBox}>
                {action.proposedTaskUpdate.changed_fields.map((field) => (
                  <View key={field} style={styles.diffLine}>
                    <Text style={styles.diffField}>{field.replace('_', ' ')}</Text>
                    <Text style={styles.diffBefore}>
                      {String(action.proposedTaskUpdate?.before?.[field] ?? '—')}
                    </Text>
                    <Text style={styles.diffArrow}>→</Text>
                    <Text style={styles.diffAfter}>
                      {String(action.proposedTaskUpdate?.after?.[field] ?? '—')}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}

          {action.actionType === 'complete_task' && action.proposedCompletion ? (
            <>
              <Text style={styles.cardTitle}>{action.proposedCompletion.title}</Text>
              <Text style={styles.cardSubtitle}>Mark this task as completed</Text>
            </>
          ) : null}

          {action.actionType === 'create_calendar_event' && action.proposedCalendarEvent ? (
            <>
              <Text style={styles.cardTitle}>{action.proposedCalendarEvent.title}</Text>
              <Text style={styles.cardSubtitle}>
                {action.proposedCalendarEvent.date} · {action.proposedCalendarEvent.start_time} –{' '}
                {action.proposedCalendarEvent.end_time}
              </Text>
              {action.proposedCalendarEvent.location ? (
                <Text style={styles.metaTag}>{action.proposedCalendarEvent.location}</Text>
              ) : null}
            </>
          ) : null}

          {action.actionType === 'update_calendar_event' &&
          action.proposedCalendarEventUpdate ? (
            <>
              <Text style={styles.cardTitle}>
                {action.proposedCalendarEventUpdate.after.title}
              </Text>
              <View style={styles.diffBox}>
                <View style={styles.diffLine}>
                  <Text style={styles.diffBefore}>
                    {action.proposedCalendarEventUpdate.before.date},{' '}
                    {action.proposedCalendarEventUpdate.before.start_time}
                  </Text>
                  <Text style={styles.diffArrow}>→</Text>
                  <Text style={styles.diffAfter}>
                    {action.proposedCalendarEventUpdate.after.date},{' '}
                    {action.proposedCalendarEventUpdate.after.start_time}
                  </Text>
                </View>
              </View>
            </>
          ) : null}

          {action.actionType === 'delete_calendar_event' &&
          action.proposedCalendarEventDelete ? (
            <>
              <Text style={styles.cardTitle}>
                {action.proposedCalendarEventDelete.event.title}
              </Text>
              <Text style={styles.cardSubtitle}>
                Remove from {action.proposedCalendarEventDelete.event.date} (
                {action.proposedCalendarEventDelete.event.start_time})
              </Text>
            </>
          ) : null}

          {action.actionType === 'draft_message' && action.proposedDraftMessage ? (
            <>
              <Text style={styles.cardTitle}>
                To: {action.proposedDraftMessage.recipient}
                {action.proposedDraftMessage.subject
                  ? ` · ${action.proposedDraftMessage.subject}`
                  : ''}
              </Text>
              <View style={styles.draftQuoteBox}>
                <Text style={styles.draftBodyText}>
                  “{action.proposedDraftMessage.body}”
                </Text>
              </View>
              <Text style={styles.deliveryNote}>
                {action.proposedDraftMessage.delivery_note ||
                  'Prepared locally in LifeOS. Approve to finalize & copy.'}
              </Text>
            </>
          ) : null}

          {action.actionType === 'create_finance_transaction' &&
          action.proposedFinanceTransaction ? (
            <>
              <Text style={styles.cardTitle}>
                {String(action.proposedFinanceTransaction.title || 'Transaction')}
              </Text>
              <Text style={styles.cardSubtitle}>
                {String(action.proposedFinanceTransaction.transaction_type) === 'credit'
                  ? 'Income (+)'
                  : 'Expense (-)'}{' '}
                · {String(action.proposedFinanceTransaction.currency || 'USD')}{' '}
                {Number(action.proposedFinanceTransaction.amount || 0).toFixed(2)}
              </Text>
              <View style={styles.metaRow}>
                <Text style={styles.metaTag}>
                  Category: {String(action.proposedFinanceTransaction.category || 'General')}
                </Text>
              </View>
            </>
          ) : null}

          {action.actionType === 'create_finance_bill' && action.proposedFinanceBill ? (
            <>
              <Text style={styles.cardTitle}>
                {String(action.proposedFinanceBill.merchant || 'Bill')}
              </Text>
              <Text style={styles.cardSubtitle}>
                {String(action.proposedFinanceBill.currency || 'USD')}{' '}
                {Number(action.proposedFinanceBill.amount || 0).toFixed(2)} · Due{' '}
                {String(action.proposedFinanceBill.due_date || '')}
              </Text>
            </>
          ) : null}

          {action.actionType === 'create_finance_subscription' &&
          action.proposedFinanceSubscription ? (
            <>
              <Text style={styles.cardTitle}>
                {String(action.proposedFinanceSubscription.name || 'Subscription')}
              </Text>
              <Text style={styles.cardSubtitle}>
                {String(action.proposedFinanceSubscription.currency || 'USD')}{' '}
                {Number(action.proposedFinanceSubscription.monthly_cost || 0).toFixed(2)} /{' '}
                {String(action.proposedFinanceSubscription.cycle_interval || 'monthly')}
              </Text>
            </>
          ) : null}

          {action.errorMessage ? (
            <Text style={styles.errorText}>{action.errorMessage}</Text>
          ) : null}
          {action.statusMessage ? (
            <Text style={styles.statusNoteText}>{action.statusMessage}</Text>
          ) : null}

          {/* Action buttons */}
          {!isTerminal ? (
            <View style={styles.buttonRow}>
              <Pressable
                onPress={() => onCancel(action.actionId)}
                disabled={isBusy}
                testID={`live-action-cancel-${action.actionId}`}
                style={styles.ghostBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel proposed action"
              >
                <Text style={styles.ghostBtnText}>Cancel</Text>
              </Pressable>
              {canEdit ? (
                <Pressable
                  onPress={startEditing}
                  disabled={isBusy}
                  testID={`live-action-edit-${action.actionId}`}
                  style={styles.secondaryBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Edit proposed action"
                >
                  <Text style={styles.secondaryBtnText}>Edit</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => onConfirm(action.actionId)}
                disabled={isBusy}
                testID={`live-action-confirm-${action.actionId}`}
                style={styles.primaryBtn}
                accessibilityRole="button"
                accessibilityLabel={
                  action.status === 'error' ? 'Retry action' : confirmLabel
                }
              >
                <Text style={styles.primaryBtnText}>
                  {action.status === 'error' ? 'Retry' : confirmLabel}
                </Text>
              </Pressable>
            </View>
          ) : action.status === 'executed' && action.actionType === 'draft_message' ? (
            <View style={styles.buttonRow}>
              <Pressable
                onPress={handleCopy}
                style={styles.secondaryBtn}
                accessibilityRole="button"
                accessibilityLabel="Copy approved draft"
                testID={`live-action-copy-${action.actionId}`}
              >
                {copied ? (
                  <Check size={13} color="#E9D5FF" />
                ) : (
                  <Copy size={13} color="#E9D5FF" />
                )}
                <Text style={[styles.secondaryBtnText, { marginLeft: 6 }]}>
                  {copied ? 'Copied' : 'Copy Draft'}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    width: '100%',
    backgroundColor: '#13131C',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.22)',
    padding: 16,
    marginBottom: 10,
  },
  cardExecuted: {
    borderColor: 'rgba(52, 211, 153, 0.34)',
  },
  cardError: {
    borderColor: 'rgba(251, 113, 133, 0.38)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  categoryLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  bodyContainer: {
    gap: 6,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#F8FAFC',
    lineHeight: 22,
  },
  cardSubtitle: {
    fontSize: 13.5,
    color: 'rgba(241, 245, 249, 0.7)',
    lineHeight: 19,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  metaTag: {
    fontSize: 12,
    color: '#C4B5FD',
    backgroundColor: 'rgba(139, 92, 246, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  diffBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: 12,
    padding: 10,
    gap: 6,
    marginTop: 4,
  },
  diffLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  diffField: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.48)',
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  diffBefore: {
    fontSize: 13,
    color: 'rgba(241, 245, 249, 0.5)',
    textDecorationLine: 'line-through',
  },
  diffArrow: {
    fontSize: 13,
    color: '#A78BFA',
    fontWeight: '700',
  },
  diffAfter: {
    fontSize: 13.5,
    color: '#F8FAFC',
    fontWeight: '600',
  },
  draftQuoteBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderLeftWidth: 2,
    borderLeftColor: '#8B5CF6',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  draftBodyText: {
    fontSize: 14,
    color: '#F1F5F9',
    lineHeight: 20,
  },
  deliveryNote: {
    fontSize: 11.5,
    color: 'rgba(241, 245, 249, 0.45)',
    marginTop: 2,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  primaryBtn: {
    backgroundColor: '#7C3AED',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  secondaryBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '600',
  },
  ghostBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  ghostBtnText: {
    color: 'rgba(241, 245, 249, 0.56)',
    fontSize: 13,
    fontWeight: '500',
  },
  editContainer: {
    gap: 8,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(241, 245, 249, 0.58)',
    letterSpacing: 0.4,
  },
  input: {
    backgroundColor: '#0C0C14',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#F8FAFC',
    fontSize: 14,
  },
  multilineInput: {
    minHeight: 74,
    textAlignVertical: 'top',
  },
  rowInputs: {
    flexDirection: 'row',
    gap: 8,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 2,
  },
  priorityChip: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
  },
  priorityChipActive: {
    backgroundColor: 'rgba(124, 58, 237, 0.25)',
    borderColor: '#8B5CF6',
  },
  priorityChipText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: 'rgba(241, 245, 249, 0.55)',
  },
  priorityChipTextActive: {
    color: '#EDE9FE',
  },
  errorText: {
    fontSize: 12.5,
    color: '#FB7185',
    marginTop: 4,
  },
  statusNoteText: {
    fontSize: 12.5,
    color: '#A7F3D0',
    marginTop: 2,
  },
});

export default LiveActionCard;
