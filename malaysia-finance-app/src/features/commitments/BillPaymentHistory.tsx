import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { nextScheduledDue, previousScheduledDue, shiftDue } from '@/domain/commitments';
import { addDays, longDate, monthKey, shiftMonth } from '@/domain/dates';
import { formatRM } from '@/domain/money';
import type { Commitment, Expense } from '@/domain/types';
import { t } from '@/i18n/t';
import { AppText } from '@/ui/AppText';
import { radius } from '@/ui/theme';
import { useTheme } from '@/ui/useTheme';

const PAGE_SIZE = 12;

type Props = {
  bill: Commitment;
  expenses: Expense[];
  today: string;
  paidOff: boolean;
  preferredDue: string | null;
  onRecordPayment: (due: string) => void;
  onDeletePayment: (payment: Expense) => void;
};

export function BillPaymentHistory({ bill, expenses, today, paidOff, preferredDue, onRecordPayment, onDeletePayment }: Props) {
  const { c } = useTheme();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const cycles = new Map<string, Expense | null>();
  let lastPaidDue: string | null = null;
  const cutoff = `${shiftMonth(monthKey(today), 2)}-01`;

  for (const expense of expenses) {
    if (expense.commitmentId !== bill.id || expense.dueDate === null) continue;
    cycles.set(expense.dueDate, expense);
    if (lastPaidDue === null || expense.dueDate > lastPaidDue) lastPaidDue = expense.dueDate;
  }

  // A paused bill has no saved pause date. Only infer missing cycles within a known active schedule.
  if (bill.active && bill.startDate !== null && (!paidOff || lastPaidDue !== null)) {
    const through = paidOff && lastPaidDue !== null && lastPaidDue < today ? lastPaidDue : today;
    const from = bill.startsOn && bill.startsOn > bill.startDate ? bill.startsOn : bill.startDate;
    let due = previousScheduledDue(bill, through);
    for (let n = 0; n <= limit && due !== null && due >= from; n++) {
      if (!cycles.has(due)) cycles.set(due, null);
      due = shiftDue(bill, due, -1);
    }
  }

  if (bill.active && !paidOff) {
    let due = nextScheduledDue(bill, today);
    while (due !== null && due < cutoff) {
      if (!cycles.has(due)) cycles.set(due, null);
      due = nextScheduledDue(bill, addDays(due, 1));
    }
  }

  const ordered = [...cycles].sort(([a], [b]) => {
    if (a === preferredDue) return -1;
    if (b === preferredDue) return 1;
    if (a >= today) return b >= today ? a.localeCompare(b) : -1;
    return b >= today ? 1 : b.localeCompare(a);
  });
  return (
    <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 10 }}>
      <AppText variant="section">{t('bill.historyTitle')}</AppText>
      {ordered.length === 0 ? <AppText variant="small" tone="muted">{t('bill.historyEmpty')}</AppText> : null}
      {ordered.slice(0, limit).map(([due, payment]) => (
        <View key={due} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, borderBottomWidth: 1, borderBottomColor: c.border, paddingVertical: 4 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="smallStrong">{t('commitments.dueOn', { date: longDate(due) })}</AppText>
            <AppText variant="small" tone={payment ? 'positive' : due < today ? 'negative' : due === today ? 'warning' : 'muted'}>
              {payment ? t('bill.historyPaidOn', { date: longDate(payment.date) })
                : t(due < today ? 'bill.historyMissed' : due === today ? 'commitments.dueToday' : 'bill.historyUpcoming')}
            </AppText>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {payment ? <AppText variant="smallStrong">{formatRM(payment.amount)}</AppText> : null}
            {payment ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('bill.deletePayment')} onPress={() => onDeletePayment(payment)}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="trash-outline" size={18} color={c.muted} />
              </Pressable>
            ) : null}
            {!payment && bill.active && !paidOff && due < cutoff ? (
              <Pressable accessibilityRole="button"
                style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center', borderRadius: radius.control, backgroundColor: c.accent }}
                accessibilityLabel={t('bill.recordCycle', { date: longDate(due) })}
                onPress={() => onRecordPayment(due)}>
                <Ionicons name="wallet-outline" size={22} color={c.onAccent} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ))}
      {ordered.length > limit ? (
        <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => setLimit((value) => value + PAGE_SIZE)}>
          <AppText variant="smallStrong" color={c.accent}>{t('bill.historyMore')}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}
