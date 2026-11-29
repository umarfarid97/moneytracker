import { useState } from 'react';
import { View } from 'react-native';
import { billDateForDueDate, clampPaymentDate } from '@/domain/bills';
import { periodKey, periodLabel } from '@/domain/budgetPeriod';
import { dayMonth } from '@/domain/dates';
import { formatRM, parseRM, senToInput } from '@/domain/money';
import type { Commitment } from '@/domain/types';
import { t } from '@/i18n/t';
import { AmountInput } from '@/ui/AmountInput';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/Button';
import { DateField } from '@/ui/DateField';
import { Chip } from '@/ui/Chip';
import { MethodBadge } from '@/ui/MethodBadge';
import { ReceiptField } from '@/ui/ReceiptField';
import { Sheet } from '@/ui/Sheet';
import { usePaymentMethods } from '@/hooks/usePaymentMethods';
import { radius } from '@/ui/theme';
import { useTheme } from '@/ui/useTheme';

type Props = {
  visible: boolean;
  bill: Commitment | null;
  /** What was paid for this bill last time, if ever. */
  lastPaid?: number | null;
  /** Amount to start with when it is not the bill's usual one (the last payment of a loan is smaller). */
  suggested?: number | null;
  dueDate: string | null;
  today: string;
  startDay: number;
  onClose: () => void;
  /** Called with the amount actually paid and the day it was paid (never after today). */
  onConfirm: (amount: number, date: string, paymentMethodId: number | null, receiptUri: string | null) => Promise<void>;
};

/** Confirms a payment; the amount starts as the bill's usual amount and can be changed. Mount with a fresh `key` per bill. */
export function MarkPaidSheet({ visible, bill, lastPaid = null, suggested = null, dueDate, today, startDay, onClose, onConfirm }: Props) {
  const [date, setDate] = useState(today);
  // A bill that changes monthly starts empty: the amount has to come from this month's bill.
  const [amountText, setAmountText] = useState(bill && !bill.variable ? senToInput(suggested ?? bill.amount) : '');
  const { c } = useTheme();
  const { data: methods } = usePaymentMethods();
  // Starts on the bill's own setting; the choice only applies to this payment.
  const [methodId, setMethodId] = useState<number | null>(bill?.paymentMethodId ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [pickingReceipt, setPickingReceipt] = useState(false);
  const amount = parseRM(amountText);
  const billDate = bill && dueDate !== null ? billDateForDueDate(bill, dueDate) : null;
  const beforeBillDate = billDate !== null && date < billDate;
  const paymentPeriod = periodKey(date, startDay);
  const duePeriod = dueDate === null ? null : periodKey(dueDate, startDay);
  const valid = amount !== null && amount > 0 && !beforeBillDate;

  async function confirm() {
    if (!valid || amount === null || busy || pickingReceipt) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(amount, clampPaymentDate(date, today), methodId, receiptUri);
      onClose();
    } catch {
      setError(t('common.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet visible={visible} title={t('commitments.markPaid')} onClose={onClose}
      footer={(
        <View style={{ gap: 8 }}>
          {error ? (
            <AppText variant="small" tone="negative">
              {error}
            </AppText>
          ) : null}
          <Button title={t('commitments.confirmPaid')} disabled={!valid || busy || pickingReceipt} onPress={confirm} />
        </View>
      )}
    >
      <View style={{ gap: 16 }}>
        {bill ? (
          <AppText variant="body" tone="muted">
            {bill.variable
              ? [
                  t('commitments.markPaidVariable', { name: bill.name }),
                  lastPaid !== null ? t('commitments.lastPaid', { amount: formatRM(lastPaid) }) : null,
                ].filter(Boolean).join(' ')
              : t('commitments.markPaidFor', { name: bill.name, amount: formatRM(suggested ?? bill.amount) })}
          </AppText>
        ) : null}
        {billDate !== null && bill?.frequency !== 'daily' ? <AppText variant="small" tone="muted">{t('addflow.billDate', { date: dayMonth(billDate) })}</AppText> : null}
        {dueDate !== null ? (
          <AppText variant="smallStrong">{t('commitments.paymentDates', { due: dayMonth(dueDate), paid: dayMonth(date) })}</AppText>
        ) : null}
        <AmountInput label={t('common.amount')} value={amountText} onChange={(text) => setAmountText(text)} />
        {methods.length > 0 ? (
          <View style={{ gap: 8 }}>
            <AppText variant="smallStrong">{t('method.field')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {methods.map((m) => (
                <Chip
                  key={m.id}
                  label={m.name}
                  accessibilityLabel={`Paid with ${m.name}`}
                  leading={<MethodBadge name={m.name} kind={m.kind} size={20} color={m.id === methodId ? c.onAccent : c.text} />}
                  selected={m.id === methodId}
                  onPress={() => setMethodId(m.id)}
                />
              ))}
            </View>
          </View>
        ) : null}
        {(
          <View style={{ gap: 6 }}>
            <AppText variant="smallStrong">{t('commitments.payDate')}</AppText>
            <View style={{ flexDirection: 'row' }}>
              <DateField label={t('commitments.payDate')} value={date} onChange={(d) => setDate(clampPaymentDate(d, today))} />
            </View>
            {beforeBillDate ? (
              <AppText variant="small" tone="negative">{t('commitments.paymentBeforeBill')}</AppText>
            ) : duePeriod !== null && paymentPeriod < duePeriod ? (
              <View style={{ backgroundColor: `${c.warning}18`, borderRadius: radius.sm, padding: 10 }}>
                <AppText variant="small" accessibilityLiveRegion="polite">
                  {t('commitments.earlyPaymentPeriod', {
                    paymentPeriod: periodLabel(paymentPeriod, startDay),
                    duePeriod: periodLabel(duePeriod, startDay),
                  })}
                </AppText>
              </View>
            ) : paymentPeriod !== periodKey(today, startDay) ? (
              <AppText variant="small" tone="muted">
                {t('commitments.payDateHint', { period: periodLabel(paymentPeriod, startDay) })}
              </AppText>
            ) : null}
          </View>
        )}
        <ReceiptField compact uri={receiptUri} onChange={setReceiptUri} disabled={busy} onPickingChange={setPickingReceipt} />
      </View>
    </Sheet>
  );
}
