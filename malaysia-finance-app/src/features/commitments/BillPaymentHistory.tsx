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
  expectedAmount: number;
  onRecordPayment: (due: string) => void;
  onDeletePayment: (payment: Expense) => void;
};

export function BillPaymentHistory({ bill, expenses, today, paidOff, expectedAmount, onRecordPayment, onDeletePayment }: Props) {
  const { c } = useTheme();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [upcomingLimit, setUpcomingLimit] = useState(PAGE_SIZE);
  const [paymentMenu, setPaymentMenu] = useState<number | null>(null);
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

  const upcoming = [...cycles].filter(([due, payment]) => due >= today && !payment).sort(([a], [b]) => a.localeCompare(b));
  const history = [...cycles].filter(([due, payment]) => due < today || payment).sort(([a], [b]) => b.localeCompare(a));
  const record = (due: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={t('bill.recordCycle', { date: longDate(due) })}
      style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12, borderRadius: radius.control, backgroundColor: c.accent }}
      onPress={() => onRecordPayment(due)}>
      <Ionicons name="wallet-outline" size={18} color={c.onAccent} />
      <AppText variant="smallStrong" color={c.onAccent}>{t('bill.recordShort')}</AppText>
    </Pressable>
  );
  const showMore = (onPress: () => void) => (
    <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }} onPress={onPress}>
      <AppText variant="smallStrong" color={c.accent}>{t('bill.historyMore')}</AppText>
    </Pressable>
  );

  return (
    <View style={{ gap: 14, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12 }}>
      {upcoming.length > 0 ? (
        <View style={{ gap: 8 }}>
          <AppText variant="section">{t('bill.historyUpcoming')}</AppText>
          {upcoming.slice(0, upcomingLimit).map(([due]) => (
            <View key={due} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: radius.control, backgroundColor: c.accentSoft }}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="smallStrong">{t('commitments.dueOn', { date: longDate(due) })}</AppText>
                <AppText variant="bodyStrong">{bill.variable ? '~' : ''}{formatRM(expectedAmount)}</AppText>
              </View>
              {record(due)}
            </View>
          ))}
          {upcoming.length > upcomingLimit ? showMore(() => setUpcomingLimit((value) => value + PAGE_SIZE)) : null}
        </View>
      ) : null}
      <View style={{ gap: 4 }}>
        <AppText variant="section">{t('bill.historyTitle')}</AppText>
        {history.length === 0 ? <AppText variant="small" tone="muted">{t('bill.historyEmpty')}</AppText> : null}
        {history.slice(0, limit).map(([due, payment]) => (
          <View key={due} style={{ borderBottomWidth: 1, borderBottomColor: c.border, paddingVertical: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="smallStrong">{t('commitments.dueOn', { date: longDate(due) })}</AppText>
                <AppText variant="small" tone={payment ? 'positive' : 'negative'}>
                  {payment ? t('bill.historyPaidOn', { date: longDate(payment.date) }) : t('bill.historyMissed')}
                </AppText>
              </View>
              {payment ? (
                <>
                  <AppText variant="smallStrong">{formatRM(payment.amount)}</AppText>
                  <Pressable accessibilityRole="button" accessibilityLabel={t('bill.paymentOptions', { date: longDate(due) })}
                    accessibilityState={{ expanded: paymentMenu === payment.id }}
                    onPress={() => setPaymentMenu(paymentMenu === payment.id ? null : payment.id)}
                    style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="ellipsis-horizontal" size={20} color={c.muted} />
                  </Pressable>
                </>
              ) : bill.active && !paidOff ? record(due) : null}
            </View>
            {payment && paymentMenu === payment.id ? (
              <Pressable accessibilityRole="button" onPress={() => { setPaymentMenu(null); onDeletePayment(payment); }}
                style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', alignSelf: 'flex-end', borderRadius: radius.control, backgroundColor: c.raised }}>
                <AppText variant="smallStrong" tone="negative">{t('bill.deletePayment')}</AppText>
              </Pressable>
            ) : null}
          </View>
        ))}
        {history.length > limit ? showMore(() => setLimit((value) => value + PAGE_SIZE)) : null}
      </View>
    </View>
  );
}
