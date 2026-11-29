import { useState } from 'react';
import { View } from 'react-native';
import { previousScheduledDue, shiftDue } from '@/domain/commitments';
import { longDate } from '@/domain/dates';
import { formatRM } from '@/domain/money';
import type { Commitment, Expense } from '@/domain/types';
import { t } from '@/i18n/t';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/Button';
import { useTheme } from '@/ui/useTheme';

const PAGE_SIZE = 12;

type Props = {
  bill: Commitment;
  expenses: Expense[];
  today: string;
  paidOff: boolean;
  onDeletePayment: (payment: Expense) => void;
};

export function BillPaymentHistory({ bill, expenses, today, paidOff, onDeletePayment }: Props) {
  const { c } = useTheme();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const cycles = new Map<string, Expense | null>();
  let lastPaidDue: string | null = null;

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

  const ordered = [...cycles].sort(([a], [b]) => b.localeCompare(a));
  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12, marginTop: 8 }}>
      <AppText variant="section">{t('bill.historyTitle')}</AppText>
      {ordered.length === 0 ? <AppText variant="small" tone="muted">{t('bill.historyEmpty')}</AppText> : null}
      {ordered.slice(0, limit).map(([due, payment]) => (
        <View key={due} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: c.border, paddingVertical: 8 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="smallStrong">{t('commitments.dueOn', { date: longDate(due) })}</AppText>
            {payment ? <AppText variant="small" tone="muted">{t('bill.historyPaidOn', { date: longDate(payment.date) })}</AppText> : null}
          </View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            {payment ? <AppText variant="smallStrong">{formatRM(payment.amount)}</AppText> : null}
            <AppText variant="smallStrong" tone={payment ? 'positive' : due < today ? 'negative' : 'warning'}>
              {t(payment ? 'bill.historyPaid' : due < today ? 'bill.historyMissed' : 'commitments.dueToday')}
            </AppText>
            {payment ? <Button compact variant="secondary" title={t('bill.deletePayment')} onPress={() => onDeletePayment(payment)} /> : null}
          </View>
        </View>
      ))}
      {ordered.length > limit ? (
        <Button compact title={t('bill.historyOlder')} variant="secondary" onPress={() => setLimit((value) => value + PAGE_SIZE)} />
      ) : null}
    </View>
  );
}
