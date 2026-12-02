import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import {
  applyBillChange, billCycleKey, billDateForDueDate, billEstimate, billStatus, lastPaidFor, paidDueDatesFor, type BillState, type BillStatus,
} from '@/domain/bills';
import { brandForBill } from '@/domain/brandLookup';
import { nextScheduledDue } from '@/domain/commitments';
import { addDays, dayMonth, longDate, monthLabel } from '@/domain/dates';
import {
  activeMonthly, instalmentNumber, loanBalance, loanProgress, nextPayment, totalOwed, type LoanProgress,
} from '@/domain/loanTracker';
import { formatRM } from '@/domain/money';
import type { Commitment, CommitmentKind } from '@/domain/types';
import { BillPaymentHistory } from '@/features/commitments/BillPaymentHistory';
import { CommitmentSheet } from '@/features/commitments/CommitmentSheet';
import { MarkPaidSheet } from '@/features/commitments/MarkPaidSheet';
import { useData } from '@/hooks/DataProvider';
import { deleteCommitment } from '@/db/repos/commitments';
import { useCommitments } from '@/hooks/useCommitments';
import { useExpenses } from '@/hooks/useExpenses';
import { useShowPending } from '@/hooks/useShowPending';
import { useToday } from '@/hooks/useToday';
import { shortMonthName } from '@/i18n/content';
import { t } from '@/i18n/t';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/Button';
import { BrandBadge } from '@/ui/BrandBadge';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { HeroCard } from '@/ui/HeroCard';
import { IconBadge } from '@/ui/IconBadge';
import { confirmDelete } from '@/ui/confirm';
import { PressableScale } from '@/ui/PressableScale';
import { ProgressBar } from '@/ui/ProgressBar';
import { Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { elevation, marineGradient, radius } from '@/ui/theme';
import { useTheme } from '@/ui/useTheme';
import { Toggle } from '@/ui/Toggle';

const LOAN_ICON = { home: 'home', car: 'car', ptptn: 'school', personal: 'cash', bnpl: 'card', installment: 'receipt' } as const;

const KIND_LOOK: Record<CommitmentKind, { icon: 'flash' | 'business' | 'repeat'; color: string }> = {
  bill: { icon: 'flash', color: '#d97706' },
  loan: { icon: 'business', color: '#4f46e5' },
  subscription: { icon: 'repeat', color: '#db2777' },
};

const KINDS: CommitmentKind[] = ['bill', 'loan', 'subscription'];

const RANK: Record<BillState, number> = { overdue: 0, due: 1, upcoming: 2, paid: 3, paused: 4, ended: 5 };

/** The brand mark for a biller or pay later provider, or null to use the plain icon of its kind. */
function brandOf(item: Commitment) {
  return brandForBill(item.name, item.kind, item.loanType);
}

function loanLine(p: LoanProgress): string {
  const parts = [t('loans.owed', { amount: formatRM(p.balance) })];
  if (p.left === null) parts.push(t('loans.never'));
  else {
    parts.push(p.left === 1 ? t('loans.left1') : t('loans.left', { count: p.left }));
    if (p.payoffDate) parts.push(t('loans.finish', { date: monthLabel(p.payoffDate.slice(0, 7)) }));
  }
  return parts.join(' · ');
}

const DUE_SOON_DAYS = 7;

function statusLabel(s: BillStatus, paidDate: string | null, frequency: Commitment['frequency']): string {
  switch (s.state) {
    case 'due':
      return t('commitments.dueToday');
    case 'overdue':
      return s.days === 1 ? t('commitments.overdue1') : t('commitments.overdue', { days: s.days });
    case 'paused':
      return t('commitments.paused');
    case 'ended':
      return t('commitments.ended');
    case 'paid':
      if (frequency && frequency !== 'monthly') return t('addflow.paidOccurrence', { date: dayMonth(paidDate ?? s.dueDate) });
      return t('commitments.paidMonth', { month: shortMonthName(Number((paidDate ?? s.dueDate).slice(5, 7))) });
    case 'upcoming':
      if (s.days > DUE_SOON_DAYS) return t('commitments.dueOn', { date: dayMonth(s.dueDate) });
      return s.days === 1 ? t('commitments.dueTomorrow') : t('commitments.dueIn', { days: s.days });
  }
}

type SheetState = { open: boolean; editing: Commitment | null; nonce: number };
type PaySheet = { open: boolean; bill: Commitment | null; dueDate: string; nonce: number };

export default function Commitments() {
  const { c, scheme } = useTheme();
  const today = useToday();
  const { db, reload, payBill, profile } = useData();
  const { data, add, update, remove } = useCommitments();
  const { data: expenses, remove: removeExpense } = useExpenses();
  const [showPending, setShowPending] = useShowPending();
  const [justPaid, setJustPaid] = useState<{ id: number; name: string } | null>(null);
  const [actionId, setActionId] = useState<number | null>(null);
  const [deleteOptions, setDeleteOptions] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [sheet, setSheet] = useState<SheetState>({ open: false, editing: null, nonce: 0 });
  const [filter, setFilter] = useState<CommitmentKind | 'all'>('all');
  const [pay, setPay] = useState<PaySheet>({ open: false, bill: null, dueDate: today, nonce: 0 });

  const rows = useMemo(() => {
    const withStatus = data.map((item) => {
      const paidDates = paidDueDatesFor(item.id, expenses);
      const base = billStatus({ commitment: item, today, paidDueDates: paidDates });
      const loan = loanProgress(item, expenses, base.dueDate);
      // A loan with nothing left to pay stops being due; it sits at the bottom as paid off.
      const status: BillStatus = loan?.paidOff && item.active ? { ...base, state: 'paused' } : base;
      const canRecord = status.state !== 'paused' && status.state !== 'ended';
      let payableDate = canRecord ? status.dueDate : null;
      const paid = new Set(paidDates.map((due) => billCycleKey(item, due)));
      while (payableDate !== null && paid.has(billCycleKey(item, payableDate))) {
        payableDate = nextScheduledDue(item, addDays(payableDate, 1));
      }
      const paidDate = paidDates.filter((date) => billCycleKey(item, date) <= billCycleKey(item, status.dueDate)).sort().at(-1) ?? null;
      return { item, status, loan, payableDate, paidDate };
    });
    return withStatus.sort((a, b) => {
      const byState = RANK[a.status.state] - RANK[b.status.state];
      if (byState !== 0) return byState;
      const byDays = a.status.state === 'overdue' ? b.status.days - a.status.days : a.status.days - b.status.days;
      return byDays || a.item.name.localeCompare(b.item.name);
    });
  }, [data, expenses, today]);

  const total = useMemo(
    () => activeMonthly(data, expenses, (item) => billEstimate(item, expenses)),
    [data, expenses],
  );
  const byKind = useMemo(
    () => KINDS.map((kind) => {
      const list = data.filter((item) => item.kind === kind);
      return {
        kind,
        rows: rows.filter((r) => r.item.kind === kind),
        count: list.length,
        total: activeMonthly(list, expenses, (item) => billEstimate(item, expenses)),
      };
    }),
    [data, rows, expenses],
  );
  const owed = useMemo(() => totalOwed(data, expenses), [data, expenses]);
  const usesMonthlyAverage = data.some((item) => item.active && item.frequency && item.frequency !== 'monthly');
  const anyVariable = data.some((item) => item.active && item.variable);

  const openSheet = (editing: Commitment | null) =>
    setSheet((s) => ({ open: true, editing, nonce: s.nonce + 1 }));
  const closeSheet = () => setSheet((s) => ({ ...s, open: false }));
  const linkedPaymentCount = sheet.editing ? expenses.filter((expense) => expense.commitmentId === sheet.editing?.id).length : 0;

  async function deleteWithOptions(withPayments: boolean) {
    const bill = sheet.editing;
    if (!bill || deleting) return;
    setDeleting(true);
    setDeleteError(false);
    try {
      if (withPayments) {
        const confirmed = await confirmDelete(
          t('bill.deleteWithPayments'), t('bill.deleteWithPaymentsWarning', { count: linkedPaymentCount }),
          t('bill.deleteWithPayments'), t('common.cancel'),
        );
        if (!confirmed) return;
        await deleteCommitment(db, bill.id, true);
        await reload();
        setJustPaid((payment) => payment && expenses.some((expense) => expense.id === payment.id && expense.commitmentId === bill.id) ? null : payment);
      } else {
        await remove(bill.id);
      }
      setDeleteOptions(false);
      closeSheet();
    } catch {
      setDeleteError(true);
    } finally {
      setDeleting(false);
    }
  }
  const openPay = (bill: Commitment, dueDate: string) =>
    setPay((p) => ({ open: true, bill, dueDate, nonce: p.nonce + 1 }));
  const closePay = () => setPay((p) => ({ ...p, open: false }));

  const selected = rows.find(({ item }) => item.id === actionId);
  const closeActions = () => {
    setActionId(null);
    setHistoryError(false);
  };

  const renderRow = ({ item, status, loan, payableDate, paidDate }: (typeof rows)[number]): ReactNode => {
    const label = loan?.paidOff ? t('loans.paidOff') : statusLabel(status, paidDate, item.frequency);
    const lastPaid = item.variable ? lastPaidFor(item.id, expenses) : null;
    const overdue = status.state === 'overdue';
    const dueToday = status.state === 'due';
    const dueSoon = status.state === 'upcoming' && status.days <= DUE_SOON_DAYS;
    const paid = status.state === 'paid' || loan?.paidOff;
    const billDate = payableDate === null || item.frequency === 'daily' ? null : billDateForDueDate(item, payableDate);
    const badgeColor = overdue ? c.negative : c.warning;
    const urgent = overdue || dueToday || dueSoon;
    const emphasized = urgent || paid || status.state === 'upcoming';
    const dateDetail = overdue || (dueSoon && status.days > 1)
      ? t('commitments.dueOn', { date: dayMonth(status.dueDate) })
      : null;
    return (
      <PressableScale
        accessibilityRole="button"
        disabled={item.id <= 0}
        onPress={() => setActionId(item.id)}
        style={[{
          backgroundColor: c.surface,
          borderRadius: radius.control + 2,
          borderLeftWidth: overdue ? 3 : 0,
          borderLeftColor: c.negative,
          paddingHorizontal: 12,
          paddingVertical: 12,
          minHeight: 68,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }, elevation(scheme)]}
      >
        {brandOf(item) ? (
          <BrandBadge {...brandOf(item)!} size={42} testID={`brand-${brandOf(item)!.id}`} />
        ) : (
          <IconBadge icon={item.kind === 'loan' ? LOAN_ICON[item.loanType ?? 'personal'] : KIND_LOOK[item.kind].icon} color={KIND_LOOK[item.kind].color} size={42} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <AppText testID="commitment-name" variant="bodyStrong" numberOfLines={1}>
            {item.name}
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 2 }}>
            <View style={urgent ? { backgroundColor: `${badgeColor}${dueSoon ? '14' : '2B'}`, borderRadius: radius.pill, paddingHorizontal: 7 } : { flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {paid ? <Ionicons name="checkmark-circle" size={14} color={c.positive} accessible={false} /> : null}
              <AppText variant={emphasized ? 'smallStrong' : 'small'} tone={emphasized ? 'text' : 'muted'}>
                {label}
              </AppText>
            </View>
            {dateDetail !== null ? <AppText variant="small" tone="muted">{dateDetail}</AppText> : null}
            {billDate !== null ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                <AppText variant="small" tone="muted" accessible={false} aria-hidden>·</AppText>
                <AppText variant="small" tone="muted" style={{ flexShrink: 1 }}>
                  {t(status.state === 'paid' ? 'addflow.nextBillDate' : 'addflow.billDate', { date: dayMonth(billDate) })}
                </AppText>
              </View>
            ) : null}
          </View>
          {item.startsOn !== null && item.startsOn > today ? (
            <AppText variant="small" tone="muted">{t('bill.starts', { date: longDate(item.startsOn) })}</AppText>
          ) : null}
          {item.endsOn !== null ? (
            <AppText variant="small" tone="muted">{t('bill.ends', { date: longDate(item.endsOn) })}</AppText>
          ) : null}
          {item.kind === 'loan' && instalmentNumber(item, today) !== null ? (
            <AppText testID="loan-instalment" variant="small" tone="muted">{t('loans.instalmentNo', { n: instalmentNumber(item, today)! })}</AppText>
          ) : null}
          {loan && !loan.paidOff ? (
            <View style={{ gap: 4 }}>
              <AppText testID="loan-line" variant="small" tone="muted">{loanLine(loan)}</AppText>
              {loan.fraction !== null ? <ProgressBar fraction={loan.fraction} /> : null}
            </View>
          ) : null}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <AppText variant="bodyStrong">
            {item.variable && lastPaid === null ? `~${formatRM(item.amount)}` : formatRM(lastPaid ?? item.amount)}
          </AppText>
          {lastPaid !== null ? <AppText variant="small" tone="muted">{t('commitments.lastPaidLabel')}</AppText> : null}
        </View>
        <Ionicons name="chevron-forward" size={16} color={c.muted} />
      </PressableScale>
    );
  };

  return (
    <Screen fab>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <AppText variant="title" style={{ flexShrink: 1 }}>{t('commitments.title')}</AppText>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={t('commitments.add')}
          hitSlop={8}
          onPress={() => openSheet(null)}
          style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="add" size={22} color={c.accentInk} />
        </PressableScale>
      </View>
      <HeroCard gradient={marineGradient} style={{ gap: 6 }}>
        <AppText variant="eyebrow" color="#D5E6F3">
          {t(usesMonthlyAverage ? 'addflow.monthlyAverage' : 'commitments.total')}
        </AppText>
        <AppText testID="commitments-total" variant="kpi" color="#FFFFFF" style={{ fontSize: 40, lineHeight: 48 }}>
          {formatRM(total)}
        </AppText>
        {anyVariable || usesMonthlyAverage ? (
          <AppText variant="small" color="#D5E6F3">
            {t(usesMonthlyAverage ? 'addflow.monthlyAverageHint' : 'commitments.totalHint')}
          </AppText>
        ) : null}
        {owed > 0 ? (
          <AppText testID="loans-owed" variant="smallStrong" color="#D5E6F3">
            {`${t('loans.totalOwed')} ${formatRM(owed)}`}
          </AppText>
        ) : null}
      </HeroCard>
      {justPaid ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: c.accentSoft, borderRadius: radius.control, paddingHorizontal: 14, paddingVertical: 10 }}>
          <AppText variant="smallStrong" color={c.accentInk} style={{ flex: 1 }}>{t('commitments.justPaid', { name: justPaid.name })}</AppText>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={t('commitments.undo')}
            hitSlop={8}
            onPress={() => {
              removeExpense(justPaid.id).catch(() => {});
              setJustPaid(null);
            }}
          >
            <AppText variant="bodyStrong" color={c.accent}>{t('commitments.undo')}</AppText>
          </PressableScale>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip compact label={t('commitments.filter.all')} selected={filter === 'all'} onPress={() => setFilter('all')} />
        {KINDS.map((kind) => (
          <Chip key={kind} compact label={t(`commitments.group.${kind}`)} selected={filter === kind} onPress={() => setFilter(kind)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <AppText variant="small" tone="muted" style={{ flex: 1 }}>{t('commitments.showPending')}</AppText>
        <Toggle accessibilityLabel={t('commitments.showPending')} value={showPending} onValueChange={setShowPending} />
      </View>
      {rows.length === 0 ? (
        <EmptyState icon="calendar-outline" text={t('commitments.none')} hint={t('commitments.noneHint')} />
      ) : (
        <View style={{ gap: 16 }}>
          {byKind.filter((g) => filter === 'all' || g.kind === filter).map((g) => (
            <View key={g.kind} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                <AppText variant="section" testID={`group-${g.kind}`}>{t(`commitments.group.${g.kind}`)}</AppText>
                {g.count > 0 ? (
                  <AppText variant="smallStrong" tone="muted" testID={`group-total-${g.kind}`}>{t('addflow.groupMonthly', { amount: formatRM(g.total) })}</AppText>
                ) : null}
              </View>
              {g.rows.length === 0 ? (
                <AppText variant="small" tone="muted">{t(`commitments.group.none.${g.kind}`)}</AppText>
              ) : (
                g.rows.map((r) => <View key={r.item.id}>{renderRow(r)}</View>)
              )}
            </View>
          ))}
        </View>
      )}
      {selected ? (
        <Sheet visible title={selected.item.name} onClose={closeActions} headerAction={(
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={t('commitments.changeSettings')}
              style={{ alignSelf: 'flex-start', width: 44, height: 44, borderRadius: radius.control, backgroundColor: c.accentSoft, justifyContent: 'center', alignItems: 'center' }}
              onPress={() => {
                closeActions();
                openSheet(selected.item);
              }}
            >
              <Ionicons name="settings-outline" size={22} color={c.accentInk} />
            </PressableScale>
        )}>
          <View style={{ gap: 8 }}>
            <BillPaymentHistory bill={selected.item} expenses={expenses} today={today} paidOff={selected.loan?.paidOff ?? false}
              expectedAmount={selected.loan ? nextPayment(selected.item, selected.loan.balance) : billEstimate(selected.item, expenses)}
              onRecordPayment={(due) => {
                closeActions();
                openPay(selected.item, due);
              }}
              onDeletePayment={async (payment) => {
                setHistoryError(false);
                const confirmed = await confirmDelete(t('bill.deletePayment'), t('bill.deletePaymentWarning', {
                  amount: formatRM(payment.amount), date: dayMonth(payment.date),
                }), t('common.delete'), t('common.cancel'));
                if (!confirmed) return;
                try {
                  await removeExpense(payment.id);
                  setJustPaid((last) => last?.id === payment.id ? null : last);
                } catch {
                  setHistoryError(true);
                }
              }}
            />
            {historyError ? <AppText variant="small" tone="negative">{t('bill.deleteFailed')}</AppText> : null}
          </View>
        </Sheet>
      ) : null}
      <CommitmentSheet
        key={`edit-${sheet.nonce}`}
        visible={sheet.open}
        existing={sheet.editing}
        currentBalance={sheet.editing ? loanBalance(sheet.editing, expenses) : null}
        onClose={closeSheet}
        onSave={async (input) => {
          if (sheet.editing) await update(applyBillChange(sheet.editing, { ...sheet.editing, ...input }, today));
          else await add(input);
        }}
        onDelete={sheet.editing ? async () => {
          const bill = sheet.editing!;
          if (linkedPaymentCount > 0) {
            setDeleteError(false);
            setDeleteOptions(true);
            return false;
          }
          const ok = await confirmDelete(
            t('confirm.deleteBill'), t('confirm.deleteBillBody', { name: bill.name }), t('common.delete'), t('common.cancel'),
          );
          if (ok) await remove(bill.id);
          return ok;
        } : undefined}
      />
      <Sheet visible={deleteOptions} title={t('bill.deleteRecurring')} onClose={() => { if (!deleting) setDeleteOptions(false); }}>
        <View style={{ gap: 12 }}>
          <AppText variant="body">{t('bill.deleteOptions', { name: sheet.editing?.name ?? '', count: linkedPaymentCount })}</AppText>
          <Button title={t('bill.deleteKeepPayments')} disabled={deleting} onPress={() => deleteWithOptions(false)} />
          <Button title={t('bill.deleteWithPayments')} variant="secondary" disabled={deleting} onPress={() => deleteWithOptions(true)} />
          <Button title={t('common.cancel')} variant="secondary" disabled={deleting} onPress={() => setDeleteOptions(false)} />
          {deleteError ? <AppText variant="small" tone="negative">{t('bill.deleteFailed')}</AppText> : null}
        </View>
      </Sheet>
      <MarkPaidSheet
        key={`pay-${pay.nonce}`}
        visible={pay.open}
        bill={pay.bill}
        lastPaid={pay.bill ? lastPaidFor(pay.bill.id, expenses) : null}
        suggested={pay.bill ? nextPayment(pay.bill, loanBalance(pay.bill, expenses)) : null}
        dueDate={pay.dueDate}
        today={today}
        startDay={profile.budgetStartDay}
        onClose={closePay}
        onConfirm={async (amount, date, paymentMethodId, receiptUri) => {
          if (!pay.bill) return;
          const saved = await payBill(pay.bill, pay.dueDate, { amount, date, paymentMethodId, receiptUri });
          if (saved) setJustPaid({ id: saved.id, name: pay.bill.name });
        }}
      />
    </Screen>
  );
}
