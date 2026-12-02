import { useMemo, useState, type ReactNode } from 'react';
import { RecurringIconBadge } from '@/ui/RecurringIconBadge';
import { IconPicker } from '@/ui/IconPicker';
import { Ionicons } from '@expo/vector-icons';
import { Platform, TextInput, View, type TextStyle } from 'react-native';
import { resolveTaxData } from '@/data/tax';
import { BILLERS } from '@/domain/billers';
import { isoWeekday, previousScheduledDue } from '@/domain/commitments';
import { SUBSCRIPTIONS } from '@/domain/subscriptions';
import { BNPL_PROVIDERS, instalmentNumber, LOAN_TYPES, startFromCycle } from '@/domain/loanTracker';
import { daysInMonth, isValidDate, monthKey } from '@/domain/dates';
import { parsePercent, parseRM, senToInput, type Sen } from '@/domain/money';
import type { Commitment, CommitmentFrequency, CommitmentKind, LoanType, NewCommitment } from '@/domain/types';
import { useCategories } from '@/hooks/useCategories';
import { usePaymentMethods } from '@/hooks/usePaymentMethods';
import { useToday } from '@/hooks/useToday';
import { methodLabel, monthName, weekdayName } from '@/i18n/content';
import { t } from '@/i18n/t';
import { AmountInput } from '@/ui/AmountInput';
import { AppText } from '@/ui/AppText';
import { brandForBill } from '@/domain/brandLookup';
import { BrandBadge } from '@/ui/BrandBadge';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { DateField } from '@/ui/DateField';
import { MethodBadge } from '@/ui/MethodBadge';
import { ReliefPicker } from '@/ui/ReliefPicker';
import { PressableScale } from '@/ui/PressableScale';
import { Sheet } from '@/ui/Sheet';
import { CATEGORY_ICONS, categoryLook, formRow, fontFamily, radius } from '@/ui/theme';
import { useTheme } from '@/ui/useTheme';
import { sanitizeNumber } from '@/ui/numeric';
import { Toggle } from '@/ui/Toggle';

const NO_WEB_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as TextStyle;

export type CommitmentInput = NewCommitment;

type Props = {
  visible: boolean;
  /** The commitment being edited, or null to add a new one. */
  existing: Commitment | null;
  /** What is still owed on `existing` after the payments recorded so far (loans only). */
  currentBalance?: Sen | null;
  onClose: () => void;
  onSave: (input: CommitmentInput) => Promise<void>;
  /** Resolves false when the person backs out of deleting, which keeps the sheet open. */
  onDelete?: () => Promise<boolean | void>;
};

type Flow = 'bill' | 'loan' | 'other';
const FLOWS: Flow[] = ['bill', 'loan', 'other'];
const FLOW_KIND: Record<Flow, CommitmentKind> = { bill: 'bill', loan: 'loan', other: 'subscription' };
const FLOW_ICON: Record<Flow, keyof typeof Ionicons.glyphMap> = {
  bill: 'document-text-outline',
  loan: 'home-outline',
  other: 'calendar-outline',
};

/** A titled white card that groups related fields. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 12, padding: 16, borderRadius: radius.card, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
      <AppText variant="eyebrow" tone="muted">{title}</AppText>
      {children}
    </View>
  );
}

/** A field label, with a red asterisk when the field is required. */
function Label({ text, required = false }: { text: string; required?: boolean }) {
  const { c } = useTheme();
  return (
    <AppText variant="smallStrong">
      {text}
      {required ? <AppText variant="smallStrong" color={c.negative}> *</AppText> : null}
    </AppText>
  );
}

function SelectRow({ label, value, leading, open, onPress, grouped = false }: {
  label: string; value: string; leading?: ReactNode; open?: boolean; onPress?: () => void; grouped?: boolean;
}) {
  const { c } = useTheme();
  const content = (
    <>
      <AppText variant="smallStrong" style={{ flex: 1 }}>{label}</AppText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '56%' }}>
        {leading}
        <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{value}</AppText>
        {onPress ? <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={c.muted} /> : null}
      </View>
    </>
  );
  const style = [formRow(c.control), grouped ? { borderWidth: 0, paddingHorizontal: 0 } : null];
  return onPress ? (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityState={{ expanded: open }} onPress={onPress} style={style}>
      {content}
    </PressableScale>
  ) : <View style={style}>{content}</View>;
}

function FieldRow({ label, required, children, grouped = false }: { label: string; required?: boolean; children: ReactNode; grouped?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={[formRow(c.control), grouped ? { borderWidth: 0, paddingHorizontal: 0 } : null]}>
      <View style={{ flex: 2 }}><Label text={label} required={required} /></View>
      <View style={{ flex: 3, minWidth: 0 }}>{children}</View>
    </View>
  );
}

type Picker = 'suggestions' | 'category' | 'method' | 'amountType' | 'schedule' | 'frequency' | 'weekday' | 'dueMonth';

const recurringCategories = {
  bill: { name: 'Bills', icon: 'receipt', aliases: ['bill', 'bil'] },
  loan: { name: 'Loan', icon: 'cash-outline', aliases: ['loans', 'pinjaman'] },
  subscription: { name: 'Subscription', icon: 'repeat-outline', aliases: ['subscriptions', 'langganan'] },
};

/** Mount with a fresh `key` each time it opens so the fields start from `existing`. */
export function CommitmentSheet({ visible, existing, currentBalance = null, onClose, onSave, onDelete }: Props) {
  const { c } = useTheme();
  const today = useToday();
  const { data: categories, add: addCategory } = useCategories();
  const { data: methods } = usePaymentMethods();
  const reliefs = useMemo(() => resolveTaxData(Number(today.slice(0, 4))).data.reliefs, [today]);

  const [icon, setIcon] = useState(existing?.icon ?? null);
  const [iconPicker, setIconPicker] = useState(false);
  const pickedIcon = CATEGORY_ICONS.find((option) => option === icon);
  const [name, setName] = useState(existing?.name ?? '');
  const [amountText, setAmountText] = useState(existing ? senToInput(existing.amount) : '');
  const [billDayText, setBillDayText] = useState(existing?.billDayOfMonth?.toString() ?? '');
  const [frequency, setFrequency] = useState<CommitmentFrequency>(existing?.frequency ?? 'monthly');
  const [dayText, setDayText] = useState(existing && existing.frequency !== 'daily' && existing.frequency !== 'weekly' ? String(existing.dayOfMonth) : '');
  const [weekday, setWeekday] = useState(existing?.frequency === 'weekly' ? existing.dayOfMonth : isoWeekday(today));
  const [dueMonth, setDueMonth] = useState(existing?.dueMonth ?? Number(today.slice(5, 7)));
  const [billLeadText, setBillLeadText] = useState(existing?.billLeadDays?.toString() ?? '');
  const [kind, setKind] = useState<CommitmentKind>(existing?.kind ?? 'bill');
  const [active, setActive] = useState(existing?.active ?? true);
  const [categoryChoice, setCategoryChoice] = useState<number | null | undefined>(existing?.categoryId);
  const [methodId, setMethodId] = useState<number | null>(existing ? existing.paymentMethodId : (methods[0]?.id ?? null));
  const [reliefId, setReliefId] = useState<string | null>(existing?.reliefId ?? null);
  const [auto, setAuto] = useState(existing?.autoRecord ?? false);
  const [variable, setVariable] = useState(existing?.variable ?? false);
  const [loanType, setLoanType] = useState<LoanType>(existing?.loanType ?? 'personal');
  const startBalance = currentBalance ?? existing?.loanBalance ?? null;
  const [balanceText, setBalanceText] = useState(startBalance !== null ? senToInput(startBalance) : '');
  const [originalText, setOriginalText] = useState(existing?.loanOriginal != null ? senToInput(existing.loanOriginal) : '');
  const [rateText, setRateText] = useState(existing?.loanRatePct != null ? String(existing.loanRatePct) : '');
  const [schedule, setSchedule] = useState<'none' | 'start' | 'cycle'>(existing?.loanStart ? 'start' : 'none');
  const [loanStart, setLoanStart] = useState(existing?.loanStart ?? today);
  const [cycleText, setCycleText] = useState('');
  const [hasStart, setHasStart] = useState(existing?.startsOn != null);
  const [startsOn, setStartsOn] = useState(existing?.startsOn ?? today);
  const [hasEnd, setHasEnd] = useState(existing?.endsOn != null);
  const [endsOn, setEndsOn] = useState(existing?.endsOn ?? today);
  const [step, setStep] = useState<'choose' | 'form'>(existing ? 'form' : 'choose');
  const [picker, setPicker] = useState<Picker | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isLoan = kind === 'loan';
  /** Loans are always a fixed payment, so the fixed / changes-monthly choice only applies to the rest. */
  const isVariable = variable && !isLoan;
  const monthly = frequency === 'monthly';
  const variableLabel = t(monthly ? 'commitments.type.variable' : 'addflow.variableAmount');
  const cycleLabel = t(monthly ? 'loans.cycleNo' : 'addflow.cycleNo');
  const optionalRM = (text: string) => (text.trim() === '' ? null : parseRM(text));
  const balance = optionalRM(balanceText);
  const original = optionalRM(originalText);
  const rate = rateText.trim() === '' ? null : parsePercent(rateText, 100);
  const cycle = /^\d{1,3}$/.test(cycleText.trim()) ? Number(cycleText) : NaN;
  const scheduleOk =
    schedule === 'none' || (schedule === 'start' ? isValidDate(loanStart) : cycle >= 1);
  const loanValid =
    !isLoan ||
    (scheduleOk &&
      (balanceText.trim() === '' || balance !== null) &&
      (originalText.trim() === '' || original !== null) &&
      (rateText.trim() === '' || rate !== null));

  const amount = parseRM(amountText);
  const day = frequency === 'daily' ? 1 : frequency === 'weekly' ? weekday
    : /^\d{1,2}$/.test(dayText.trim()) ? Number(dayText) : NaN;
  const recurrence = { frequency, dayOfMonth: day, dueMonth: frequency === 'yearly' ? dueMonth : null };
  const datesOk =
    (!hasStart || isValidDate(startsOn)) && (!hasEnd || isValidDate(endsOn)) && (!hasStart || !hasEnd || endsOn >= startsOn);
  const billDay = frequency !== 'monthly' || billDayText.trim() === '' ? null : Number(billDayText);
  const billLeadDays = (frequency === 'weekly' || frequency === 'yearly') && billLeadText !== '' ? Number(billLeadText) : null;
  const maxDueDay = frequency === 'yearly' ? daysInMonth(2024, dueMonth) : 31;
  const maxLeadDays = frequency === 'weekly' ? 6 : 364;
  const billLeadValid = billLeadDays === null || (Number.isInteger(billLeadDays) && billLeadDays >= 0 && billLeadDays <= maxLeadDays);
  const billDayValid = billDay === null || (Number.isInteger(billDay) && billDay >= 1 && billDay <= 31);
  const valid = billLeadValid && billDayValid && name.trim() !== '' && amount !== null && amount > 0 && day >= 1 && day <= maxDueDay && loanValid && datesOk;

  async function run(action: () => Promise<boolean | void>) {
    setBusy(true);
    setError(null);
    try {
      if ((await action()) !== false) onClose();
    } catch {
      setError(t('common.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  /**
   * The loan columns to save. A balance typed in (or a changed rate) starts counting payments from today;
   * leaving both alone keeps the saved balance and its date, so earlier payments keep counting.
   */
  function loanFields(): Pick<Commitment, 'loanType' | 'loanBalance' | 'loanBalanceDate' | 'loanOriginal' | 'loanRatePct' | 'loanStart'> {
    if (!isLoan) return { loanType: null, loanBalance: null, loanBalanceDate: null, loanOriginal: null, loanRatePct: null, loanStart: null };
    const unchanged =
      existing?.loanBalance != null && balance === startBalance && rate === existing.loanRatePct && frequency === (existing.frequency ?? 'monthly');
    return {
      loanType,
      loanBalance: unchanged ? existing!.loanBalance : balance,
      loanBalanceDate: balance === null ? null : unchanged ? existing!.loanBalanceDate : today,
      loanOriginal: original,
      loanRatePct: rate,
      loanStart: schedule === 'none' ? null : schedule === 'start' ? loanStart : startFromCycle(cycle, recurrence, today),
    };
  }

  const field = {
    ...NO_WEB_OUTLINE,
    minHeight: 46,
    paddingHorizontal: 0,
    textAlign: 'right',
    color: c.text,
    fontFamily: fontFamily.medium,
    fontSize: 16,
  } as const;

  const nameField = (
    <FieldRow label={t('commitments.name')} required grouped>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <TextInput accessibilityLabel={t('commitments.name')} value={name} onChangeText={setName}
          placeholder={t('addflow.namePlaceholder')} placeholderTextColor={c.muted} style={[field, { flex: 1, minWidth: 0 }]} />
        {existing === null || isLoan ? (
          <PressableScale accessibilityRole="button" accessibilityLabel={t('addflow.suggestions')}
            onPress={() => setPicker('suggestions')}
            style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="color-wand-outline" size={20} color={c.accent} />
          </PressableScale>
        ) : null}
      </View>
    </FieldRow>
  );
  const schedulePair = { flexDirection: 'row', alignItems: 'stretch', gap: 12 } as const;
  const scheduleColumn = { flex: 1, minWidth: 0, gap: 6, justifyContent: 'space-between' } as const;
  const dayInput = { ...field, ...formRow(c.control), textAlign: 'left' } as const;
  const scheduleFields = (
    <>
      <SelectRow label={t('addflow.repeat')} value={t(`addflow.frequency.${frequency}`)}
        open={picker === 'frequency'} onPress={() => setPicker('frequency')} />
      {frequency === 'weekly' ? (
        <SelectRow label={t('addflow.dueWeekday')} value={weekdayName(weekday % 7)}
          open={picker === 'weekday'} onPress={() => setPicker('weekday')} />
      ) : null}
      {frequency === 'yearly' ? (
        <SelectRow label={t('addflow.dueMonth')} value={monthName(dueMonth)}
          open={picker === 'dueMonth'} onPress={() => setPicker('dueMonth')} />
      ) : null}
      {frequency === 'monthly' || frequency === 'yearly' ? (
        <View style={schedulePair}>
          {frequency === 'monthly' ? (
            <View style={scheduleColumn}>
              <Label text={t('addflow.billDayShort')} />
              <TextInput accessibilityLabel={t('addflow.billDay')} value={billDayText}
                onChangeText={(text) => setBillDayText(sanitizeNumber(text, 0))}
                keyboardType="number-pad" maxLength={2} placeholder={t('addflow.selectDay')} placeholderTextColor={c.muted} style={dayInput} />
            </View>
          ) : null}
          <View style={scheduleColumn}>
            <Label text={t('addflow.dueDayShort')} required />
            <TextInput accessibilityLabel={t('commitments.day')} value={dayText}
              onChangeText={(text) => setDayText(sanitizeNumber(text, 0))}
              keyboardType="number-pad" maxLength={2} placeholder={maxDueDay === 31 ? t('addflow.selectDay') : `1 – ${maxDueDay}`}
              placeholderTextColor={c.muted} style={dayInput} />
          </View>
        </View>
      ) : null}
      {frequency === 'weekly' || frequency === 'yearly' ? (
        <FieldRow label={t('addflow.billLeadDays')}>
          <TextInput accessibilityLabel={t('addflow.billLeadDays')} value={billLeadText}
            onChangeText={(text) => setBillLeadText(sanitizeNumber(text, 0))}
            keyboardType="number-pad" maxLength={3} placeholder={`0–${maxLeadDays}`}
            placeholderTextColor={c.muted} style={field} />
        </FieldRow>
      ) : null}
      {billDay !== null && billDay > day ? <AppText variant="small" tone="muted">{t('addflow.billDayHint')}</AppText> : null}
    </>
  );
  const defaultCategory = recurringCategories[kind];
  const savedDefault = [defaultCategory.name.toLowerCase(), ...defaultCategory.aliases]
    .map((name) => categories.find((cat) => cat.name.trim().toLowerCase() === name))
    .find((cat) => cat !== undefined);
  const categoryId = categoryChoice === undefined ? savedDefault?.id ?? null : categoryChoice;
  const missingDefault = categoryChoice === undefined && !savedDefault;
  const selectedCategory = missingDefault ? defaultCategory : categories.find((cat) => cat.id === categoryId);
  const selectedMethod = methods.find((method) => method.id === methodId);
  const categoryIcon = (category: Pick<(typeof categories)[number], 'name' | 'icon'>) => {
    const look = categoryLook(category.name, category.icon);
    return <Ionicons name={look.icon} size={18} color={look.color} />;
  };
  const methodIcon = (method: (typeof methods)[number]) => (
    <MethodBadge name={method.name} kind={method.kind} size={20} color={c.text} />
  );
  const categoryBlock = (
    <SelectRow grouped label={t('addflow.category')} value={selectedCategory?.name ?? '-'}
      leading={selectedCategory ? categoryIcon(selectedCategory) : null}
      open={picker === 'category'} onPress={() => setPicker('category')} />
  );
  const methodBlock = (
    <SelectRow grouped label={t('method.field')} value={selectedMethod ? methodLabel(selectedMethod.name) : t('methods.noMethod')}
      leading={selectedMethod ? methodIcon(selectedMethod) : null}
      open={picker === 'method'} onPress={() => setPicker('method')} />
  );
  const reliefBlock = (
    <ReliefPicker sideBySide grouped reliefs={reliefs} value={reliefId} onChange={setReliefId} />
  );
  const dateColumn = (label: string, on: boolean, setOn: (v: boolean) => void, value: string, setValue: (v: string) => void) => (
    <View style={scheduleColumn}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24, gap: 4 }}>
        <Label text={label} />
        {on ? (
          <PressableScale accessibilityRole="button" accessibilityLabel={`${t('bill.clearDate')} ${label}`}
            onPress={() => setOn(false)} hitSlop={8}
            style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close" size={18} color={c.muted} />
          </PressableScale>
        ) : null}
      </View>
      <View style={formRow(c.control)}>
        <DateField label={label} value={on ? value : ''} placeholder={t('bill.setDate')} borderless
          onChange={(date) => { setValue(date); setOn(true); }} />
      </View>
    </View>
  );
  const datesBlock = (
    <>
      <View style={schedulePair}>
        {dateColumn(t('bill.startDate'), hasStart, setHasStart, startsOn, setStartsOn)}
        {dateColumn(t('bill.endDate'), hasEnd, setHasEnd, endsOn, setEndsOn)}
      </View>
      <AppText variant="small" tone="muted">{t('bill.datesHint')}</AppText>
    </>
  );
  // A bill that changes every month can't be recorded for you: its amount is only known when paid.
  const autoRow = isVariable ? null : (
    <View style={{ gap: 4 }}>
      <FieldRow grouped label={t('commitments.auto')}>
        <View style={{ alignItems: 'flex-end' }}>
          <Toggle accessibilityLabel={t('commitments.auto')} value={auto} onValueChange={setAuto} />
        </View>
      </FieldRow>
      <AppText variant="small" tone="muted">{t('commitments.autoHint')}</AppText>
    </View>
  );

  const flow: Flow = isLoan ? 'loan' : kind === 'subscription' ? 'other' : 'bill';
  const choosing = step === 'choose';
  const chooseFlow = (f: Flow) => {
    if (FLOW_KIND[f] !== kind) {
      setName('');
      setCategoryChoice(undefined);
    }
    setKind(FLOW_KIND[f]);
    setVariable(false);
    setStep('form');
  };

  const divider = <View style={{ height: 1, backgroundColor: c.border }} />;
  const moreOptions = (
    <Section title={t('addflow.more')}>
      <View>
        {methodBlock}
        {divider}
        {reliefBlock}
        {autoRow ? <>{divider}{autoRow}</> : null}
      </View>
    </Section>
  );

  const suggestions = (dismiss: () => void) => (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {isLoan ? (
          <>
            {LOAN_TYPES.map((lt) => (
              <Chip key={lt} label={t(`loans.type.${lt}`)}
                leading={<BrandBadge {...brandForBill('', 'loan', lt)!} size={22} />}
                selected={loanType === lt && name === t(`loans.type.${lt}`)}
                onPress={() => { setLoanType(lt); setName(t(`loans.type.${lt}`)); dismiss(); }} />
            ))}
            {BNPL_PROVIDERS.map((provider) => (
              <Chip key={provider.id} label={provider.name} accessibilityLabel={`Pay later ${provider.name}`}
                leading={<BrandBadge id={provider.id} initials={provider.initials} color={provider.color} ink={provider.ink} size={22} />}
                selected={loanType === 'bnpl' && name === provider.name}
                onPress={() => { setLoanType('bnpl'); setName(provider.name); dismiss(); }} />
            ))}
          </>
        ) : kind === 'subscription' ? SUBSCRIPTIONS.map((brand) => (
          <Chip key={brand.id} label={brand.name} accessibilityLabel={`Subscription ${brand.name}`}
            leading={<BrandBadge id={brand.id} initials={brand.initials} color={brand.color} ink={brand.ink} size={22} />}
            selected={name === brand.name}
            onPress={() => {
              setName(brand.name);
              setVariable(false);
              dismiss();
            }} />
        )) : BILLERS.map((brand) => (
          <Chip key={brand.id} label={brand.name} accessibilityLabel={`Biller ${brand.name}`}
            leading={<BrandBadge id={brand.id} initials={brand.initials} color={brand.color} ink={brand.ink} icon={brand.icon} size={22} />}
            selected={name === brand.name}
            onPress={() => {
              setName(brand.name);
              setKind(brand.kind);
              setVariable(brand.variable);
              dismiss();
            }} />
        ))}
      </View>
      {isLoan ? null : <AppText variant="small" tone="muted">{t(kind === 'subscription' ? 'subscriptions.hint' : 'billers.hint')}</AppText>}
    </View>
  );

  const pickerTitles: Record<Picker, string> = {
    suggestions: t('addflow.suggestions'), category: t('addflow.category'), method: t('method.field'),
    amountType: t('addflow.amountType'), schedule: t('loans.schedule'),
    frequency: t('addflow.repeat'), weekday: t('addflow.dueWeekday'), dueMonth: t('addflow.dueMonth'),
  };
  const pickerOptions = (dismiss: () => void) => {
    if (picker === 'suggestions') return suggestions(dismiss);
    const options: { key: number | string; label: string; accessibilityLabel?: string; icon?: ReactNode; hint?: string; selected: boolean; select: () => void }[] = picker === 'category' ? categories.map((cat) => ({
      key: cat.id, label: cat.name, accessibilityLabel: `Bill category ${cat.name}`, icon: categoryIcon(cat),
      selected: cat.id === categoryId, select: () => setCategoryChoice(cat.id),
    })).concat(!savedDefault ? [{
      key: -1, label: defaultCategory.name, accessibilityLabel: `Bill category ${defaultCategory.name}`,
      icon: categoryIcon(defaultCategory), selected: missingDefault, select: () => setCategoryChoice(undefined),
    }] : []) : picker === 'method' ? methods.map((method) => ({
      key: method.id, label: methodLabel(method.name), accessibilityLabel: `Bill method ${method.name}`, icon: methodIcon(method),
      selected: method.id === methodId, select: () => setMethodId(method.id),
    })) : picker === 'amountType' ? ([false, true] as const).map((value) => ({
      key: String(value), label: value ? variableLabel : t('commitments.type.fixed'),
      hint: t(value
        ? monthly ? 'commitments.type.variableHint' : 'addflow.variableHint'
        : monthly ? 'commitments.type.fixedHint' : 'addflow.fixedHint'),
      selected: variable === value, select: () => setVariable(value),
    })) : picker === 'frequency' ? (['monthly', 'yearly'] as const).map((value) => ({
      key: value, label: t(`addflow.frequency.${value}`), selected: frequency === value, select: () => setFrequency(value),
    })) : picker === 'weekday' ? Array.from({ length: 7 }, (_, index) => ({
      key: index, label: weekdayName((index + 1) % 7), selected: weekday === index + 1, select: () => setWeekday(index + 1),
    })) : picker === 'dueMonth' ? Array.from({ length: 12 }, (_, index) => ({
      key: index, label: monthName(index + 1), selected: dueMonth === index + 1, select: () => setDueMonth(index + 1),
    })) : (['none', 'start', 'cycle'] as const).map((value) => ({
      key: value, label: t(`loans.schedule.${value}`), selected: schedule === value, select: () => setSchedule(value),
    }));
    return (
      <View style={{ gap: 4 }}>
        {options.map((option) => (
          <PressableScale key={option.key} accessibilityRole="button"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected: option.selected }}
            onPress={() => { option.select(); dismiss(); }}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.control, backgroundColor: option.selected ? c.accentSoft : c.surface }}>
            {option.icon}
            <View style={{ flex: 1 }}>
              <AppText variant="body">{option.label}</AppText>
              {option.hint ? <AppText variant="small" tone="muted">{option.hint}</AppText> : null}
            </View>
            {option.selected ? <Ionicons name="checkmark" size={18} color={c.accent} /> : null}
          </PressableScale>
        ))}
      </View>
    );
  };

  const details = (
    <Section title={t('addflow.details')}>
      <View>
        {nameField}
        {divider}
        {categoryBlock}
        {divider}
        <SelectRow grouped label={t('commitments.icon')}
          value={pickedIcon ? t('categories.iconOption', { name: pickedIcon.replace(/-outline$/, '').replace(/-/g, ' ') }) : t('commitments.iconAutomatic')}
          leading={pickedIcon ? <RecurringIconBadge icon={pickedIcon} size={24} /> : null}
          open={iconPicker} onPress={() => setIconPicker(true)} />
        {!isLoan ? (
          <>
            {divider}
            <SelectRow grouped label={t('addflow.amountType')} value={variable ? variableLabel : t('commitments.type.fixed')}
              open={picker === 'amountType'} onPress={() => setPicker('amountType')} />
          </>
        ) : null}
      </View>
      <AmountInput large highlighted required label={t(isLoan ? monthly ? 'loans.payment' : 'addflow.paymentAmount' : variable ? 'commitments.estimate' : 'common.amount')}
        value={amountText} onChange={(text) => setAmountText(text)} />
    </Section>
  );

  const chooser = (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.card, paddingHorizontal: 14 }}>
      {FLOWS.map((flow, index) => (
        <PressableScale
          key={flow}
          accessibilityRole="button"
          accessibilityLabel={`${t(`addflow.${flow}.title`)}. ${t(`addflow.${flow}.desc`)}`}
          onPress={() => chooseFlow(flow)}
          style={{
            minHeight: 72, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12,
            borderTopWidth: index === 0 ? 0 : 1, borderTopColor: c.border,
          }}
        >
          <View style={{ width: 44, height: 44, borderRadius: radius.sm, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={FLOW_ICON[flow]} size={23} color={c.accent} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">{t(`addflow.${flow}.title`)}</AppText>
            <AppText variant="small" tone="muted">{t(`addflow.${flow}.desc`)}</AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={c.accent} />
        </PressableScale>
      ))}
    </View>
  );

  const footer = choosing ? undefined : (
    <View style={{ gap: 8 }}>
      {error ? (
        <AppText variant="small" tone="negative">
          {error}
        </AppText>
      ) : null}
      {!billLeadValid ? (
        <AppText variant="small" tone="negative">{t('addflow.billLeadInvalid', { max: maxLeadDays })}</AppText>
      ) : null}
      {!billDayValid ? (
        <AppText variant="small" tone="negative">{t('addflow.billDayInvalid')}</AppText>
      ) : null}
      {!datesOk ? (
        <AppText variant="small" tone="negative">{t('bill.endBeforeStart')}</AppText>
      ) : null}
      {!valid && billLeadValid && billDayValid && loanValid && datesOk ? (
        <AppText variant="small" tone="muted">
          {name.trim() === '' ? t('commitments.need.name') : amount === null || amount <= 0 ? t('commitments.need.amount') : t(frequency === 'yearly' ? 'addflow.dueDayInvalid' : 'commitments.need.day', { max: maxDueDay })}
        </AppText>
      ) : null}
      <Button
        title={existing ? t('common.save') : t(`addflow.save.${flow}`)}
        disabled={!valid || busy}
        onPress={() =>
          run(async () => {
            const schedule = {
              ...recurrence, startsOn: hasStart ? startsOn : null, endsOn: hasEnd ? endsOn : null,
            };
            const dueThisMonth = !existing && monthly ? previousScheduledDue(schedule, today) : null;
            const trackingStart = dueThisMonth && monthKey(dueThisMonth) === monthKey(today) ? dueThisMonth : today;
            const savedCategoryId = missingDefault
              ? (await addCategory({ name: defaultCategory.name, icon: defaultCategory.icon })).id
              : categoryId;
            return onSave({
              name: name.trim(), amount: amount ?? 0, ...schedule, billDayOfMonth: billDay, billLeadDays, kind, active, icon,
              categoryId: savedCategoryId, paymentMethodId: methodId, reliefId, autoRecord: auto && !isVariable, variable: isVariable,
              startDate: existing?.startDate ?? trackingStart,
              ...loanFields(),
            });
          })
        }
      />
      {existing && onDelete ? (
        <Button title={t('common.delete')} variant="secondary" disabled={busy} onPress={() => run(onDelete)} />
      ) : null}
    </View>
  );

  return (
    <>
      <Sheet
        tall
        leadingTitle={choosing}
        visible={visible}
        title={existing ? t('commitments.edit') : t(choosing ? 'commitments.add' : `addflow.screen.${flow}`)}
        onClose={onClose}
        onBack={!existing && !choosing ? () => setStep('choose') : undefined}
        footer={footer}
      >
        {choosing ? chooser : (
          <View style={{ gap: 14 }}>
            {details}
            {isLoan ? (
              <>
                <Section title={t('loans.sec.amounts')}>
                  <View>
                    <AmountInput plain sideBySide grouped label={t('loans.balance')} value={balanceText} onChange={(text) => setBalanceText(text)} />
                    {divider}
                    <AmountInput plain sideBySide grouped label={t('loans.original')} value={originalText} onChange={(text) => setOriginalText(text)} />
                    {divider}
                    <FieldRow grouped label={t('loans.rate')}>
                      <TextInput
                        accessibilityLabel={t('loans.rate')}
                        value={rateText}
                        onChangeText={(text) => setRateText(sanitizeNumber(text, 2))}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={c.muted}
                        style={field}
                      />
                    </FieldRow>
                  </View>
                </Section>
                <Section title={t('loans.sec.schedule')}>
                  {scheduleFields}
                  {datesBlock}
                  <View style={{ gap: 8 }}>
                    <SelectRow label={t('loans.schedule')} value={t(`loans.schedule.${schedule}`)}
                      open={picker === 'schedule'} onPress={() => setPicker('schedule')} />
                    {schedule === 'start' ? (
                      <>
                        <FieldRow label={t('loans.startDate')}>
                          <DateField borderless label={t('loans.startDate')} value={loanStart} onChange={setLoanStart} />
                        </FieldRow>
                        {isValidDate(loanStart) && instalmentNumber({ loanStart, frequency }, today) !== null ? (
                          <AppText variant="small" tone="muted">{t('loans.instalmentNo', { n: instalmentNumber({ loanStart, frequency }, today)! })}</AppText>
                        ) : null}
                      </>
                    ) : null}
                    {schedule === 'cycle' ? (
                      <>
                        <FieldRow label={cycleLabel}>
                          <TextInput
                            accessibilityLabel={cycleLabel}
                            value={cycleText}
                            onChangeText={(text) => setCycleText(sanitizeNumber(text, 0))}
                            keyboardType="number-pad"
                            maxLength={3}
                            placeholder="1"
                            placeholderTextColor={c.muted}
                            style={field}
                          />
                        </FieldRow>
                        <AppText variant="small" tone="muted">{t(monthly ? 'loans.cycleHint' : 'addflow.cycleHint')}</AppText>
                      </>
                    ) : null}
                  </View>
                </Section>
              </>
            ) : (
              <Section title={t('loans.sec.schedule')}>
                {scheduleFields}
                {datesBlock}
              </Section>
            )}
            {moreOptions}
            {existing ? (
              <FieldRow label={t('commitments.active')}>
                <View style={{ alignItems: 'flex-end' }}>
                  <Toggle accessibilityLabel={t('commitments.active')} value={active} onValueChange={setActive} />
                </View>
              </FieldRow>
            ) : null}
          </View>
        )}
      </Sheet>
      <IconPicker visible={visible && iconPicker} selected={pickedIcon}
        renderIcon={(option) => <RecurringIconBadge icon={option} size={30} />}
        onPick={(value) => { setIcon(value); setIconPicker(false); }}
        onAutomatic={() => { setIcon(null); setIconPicker(false); }}
        onClose={() => setIconPicker(false)} />
      <Sheet visible={visible && picker !== null} title={picker ? pickerTitles[picker] : ''}
        onClose={() => setPicker(null)}>
        {pickerOptions}
      </Sheet>
    </>
  );
}
