import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { billCycleKey, billDateForDueDate } from '@/domain/bills';
import { nextScheduledDue, previousScheduledDue, shiftDue } from '@/domain/commitments';
import { addDays, longDate, monthKey, shiftMonth } from '@/domain/dates';
import { formatRM } from '@/domain/money';
import type { Commitment, Expense } from '@/domain/types';
import { t } from '@/i18n/t';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/Button';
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
  const [earlyOpen, setEarlyOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const cycles = new Map<string, Expense | null>();
  const paidCycles = new Set<string>();
  let lastPaidDue: string | null = null;
  const currentMonth = monthKey(today);
  const cutoff = `${shiftMonth(currentMonth, 2)}-01`;

  for (const expense of expenses) {
    if (expense.commitmentId !== bill.id || expense.dueDate === null) continue;
    cycles.set(expense.dueDate, expense);
    paidCycles.add(billCycleKey(bill, expense.dueDate));
    if (lastPaidDue === null || expense.dueDate > lastPaidDue) lastPaidDue = expense.dueDate;
  }

  // A paused bill has no saved pause date. Only infer missing cycles within a known active schedule.
  if (bill.active && bill.startDate !== null && (!paidOff || lastPaidDue !== null)) {
    const through = paidOff && lastPaidDue !== null && lastPaidDue < today ? lastPaidDue : today;
    const from = bill.startsOn && bill.startsOn > bill.startDate ? bill.startsOn : bill.startDate;
    let due = previousScheduledDue(bill, through);
    let pastCount = 0;
    while (due !== null && due >= from && pastCount <= limit) {
      if (monthKey(due) < currentMonth) pastCount++;
      if (!paidCycles.has(billCycleKey(bill, due))) cycles.set(due, null);
      due = shiftDue(bill, due, -1);
    }
  }

  if (bill.active && !paidOff) {
    let due = nextScheduledDue(bill, today);
    while (due !== null && due < cutoff) {
      if (!paidCycles.has(billCycleKey(bill, due))) cycles.set(due, null);
      due = nextScheduledDue(bill, addDays(due, 1));
    }
  }

  const ordered = [...cycles].sort(([a], [b]) => a.localeCompare(b));
  const current = ordered.filter(([due]) => monthKey(due) === currentMonth);
  const upcoming = ordered.filter(([due]) => monthKey(due) > currentMonth);
  const past = ordered.filter(([due]) => monthKey(due) < currentMonth).reverse();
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
  const sectionToggle = (label: string, expanded: boolean, toggle: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded }}
      onPress={toggle} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: c.border }}>
      <AppText variant="bodyStrong" style={{ flex: 1 }}>{label}</AppText>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={c.accent} />
    </Pressable>
  );
  const deletePayment = (payment: Expense) => (
    <Pressable accessibilityRole="button" accessibilityLabel={t('bill.deletePayment')}
      onPress={() => onDeletePayment(payment)}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="trash-outline" size={20} color={c.negative} />
    </Pressable>
  );

  const renderCycle = ([due, payment]: [string, Expense | null], highlighted: boolean) => {
    const canRecord = !payment && bill.active && !paidOff && due < cutoff;
    const card = highlighted && !payment;
    return (
      <View key={due} style={[
        { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
        card
          ? { padding: 12, borderRadius: radius.control, backgroundColor: c.accentSoft }
          : { borderBottomWidth: 1, borderBottomColor: c.border, paddingVertical: 4 },
      ]}>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="smallStrong">{t('commitments.dueOn', { date: longDate(due) })}</AppText>
          {payment ? (
            <AppText variant="small" tone="positive">{t('bill.historyPaidOn', { date: longDate(payment.date) })}</AppText>
          ) : card ? (
            <>
              <AppText variant="bodyStrong">{bill.variable ? '~' : ''}{formatRM(expectedAmount)}</AppText>
              {due <= today ? (
                <AppText variant="small" tone={due < today ? 'negative' : 'warning'}>
                  {t(due < today ? 'bill.historyMissed' : 'commitments.dueToday')}
                </AppText>
              ) : null}
            </>
          ) : (
            <AppText variant="small" tone="negative">{t('bill.historyMissed')}</AppText>
          )}
        </View>
        {payment ? (
          <>
            <AppText variant="smallStrong">{formatRM(payment.amount)}</AppText>
            {deletePayment(payment)}
          </>
        ) : canRecord ? record(due) : null}
      </View>
    );
  };

  const currentCard = ([due, payment]: [string, Expense | null], index: number) => {
    const canRecord = !payment && bill.active && !paidOff;
    const billDate = billDateForDueDate(bill, due);
    return (
      <View key={due} style={{ gap: 8, padding: 14, borderRadius: radius.control, backgroundColor: c.accentSoft }}>
        {index === 0 ? <AppText variant="bodyStrong">{t('bill.historyCurrent')}</AppText> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 8 }}>
          <View style={{ gap: 2 }}>
            <AppText variant="small" tone="muted">{t('addflow.billDay')}</AppText>
            <AppText variant="smallStrong">{billDate ? longDate(billDate) : t('bill.dateNotSet')}</AppText>
          </View>
          <View style={{ gap: 2 }}>
            <AppText variant="small" tone="muted">{t('commitments.day')}</AppText>
            <AppText variant="smallStrong">{longDate(due)}</AppText>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <AppText variant="kpi">{!payment && bill.variable ? '~' : ''}{formatRM(payment?.amount ?? expectedAmount)}</AppText>
          {!payment && due <= today ? (
            <View style={{ backgroundColor: c.warning + '22', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm }}>
              <AppText variant="smallStrong" tone={due === today ? 'warning' : 'negative'}>
                {t(due === today ? 'commitments.dueToday' : 'bill.historyMissed')}
              </AppText>
            </View>
          ) : null}
        </View>
        {payment ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <AppText variant="small" tone="positive">{t('bill.historyPaidOn', { date: longDate(payment.date) })}</AppText>
            {deletePayment(payment)}
          </View>
        ) : canRecord ? (
          <Button title={t('commitments.recordPayment')} accessibilityLabel={t('bill.recordCycle', { date: longDate(due) })}
            onPress={() => onRecordPayment(due)} />
        ) : null}
      </View>
    );
  };

  return (
    <View style={{ gap: 14, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12 }}>
      {current.length > 0 ? (
        <View style={{ gap: 8 }}>
          {current.map(currentCard)}
        </View>
      ) : null}
      {upcoming.length > 0 ? (
        <View style={{ gap: 4 }}>
          {sectionToggle(t(upcoming.some(([, payment]) => !payment) ? 'bill.payNextEarly' : 'bill.historyUpcoming'), earlyOpen, () => setEarlyOpen(!earlyOpen))}
          {earlyOpen ? upcoming.slice(0, upcomingLimit).map((cycle) => renderCycle(cycle, true)) : null}
          {earlyOpen && upcoming.length > upcomingLimit ? showMore(() => setUpcomingLimit((value) => value + PAGE_SIZE)) : null}
        </View>
      ) : null}
      <View style={{ gap: 4 }}>
        {sectionToggle(t('bill.historyTitle'), historyOpen, () => setHistoryOpen(!historyOpen))}
        {historyOpen && past.length === 0 ? <AppText variant="small" tone="muted">{t('bill.historyEmpty')}</AppText> : null}
        {historyOpen ? past.slice(0, limit).map((cycle) => renderCycle(cycle, false)) : null}
        {historyOpen && past.length > limit ? showMore(() => setLimit((value) => value + PAGE_SIZE)) : null}
      </View>
    </View>
  );
}
