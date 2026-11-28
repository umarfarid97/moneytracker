import { useMemo, useState, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, TextInput, View } from 'react-native';
import { resolveTaxData } from '@/data/tax';
import { BILLERS } from '@/domain/billers';
import { SUBSCRIPTIONS } from '@/domain/subscriptions';
import { BNPL_PROVIDERS, instalmentNumber, LOAN_TYPES, startFromCycle } from '@/domain/loanTracker';
import { Reveal } from '@/ui/Reveal';
import { isValidDate } from '@/domain/dates';
import { parsePercent, parseRM, senToInput, type Sen } from '@/domain/money';
import type { Commitment, CommitmentKind, LoanType, NewCommitment } from '@/domain/types';
import { useCategories } from '@/hooks/useCategories';
import { usePaymentMethods } from '@/hooks/usePaymentMethods';
import { useToday } from '@/hooks/useToday';
import { methodLabel } from '@/i18n/content';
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
import { categoryLook, controlHeight, fontFamily, radius } from '@/ui/theme';
import { useTheme } from '@/ui/useTheme';
import { sanitizeNumber } from '@/ui/numeric';
import { Toggle } from '@/ui/Toggle';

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
    <View style={{ gap: 14, padding: 14, borderRadius: radius.control, borderWidth: 1, borderColor: c.control, backgroundColor: c.surface }}>
      <AppText variant="bodyStrong">{title}</AppText>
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

/** A round icon on a tinted disc: `tone` is the icon colour and the disc is a soft wash of it. */
function TintDisc({ icon, tone, size = 48 }: { icon: keyof typeof Ionicons.glyphMap; tone: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: `${tone}26`, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={tone} />
    </View>
  );
}

function SelectRow({ label, value, leading, open, onPress }: {
  label: string; value: string; leading?: ReactNode; open?: boolean; onPress?: () => void;
}) {
  const { c } = useTheme();
  const content = (
    <>
      <AppText variant="smallStrong" style={{ flex: 1 }}>{label}</AppText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '56%' }}>
        {leading}
        <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{value}</AppText>
        {onPress ? <Ionicons name="chevron-down" size={16} color={c.muted} /> : null}
      </View>
    </>
  );
  const style = {
    minHeight: 44, borderRadius: radius.control, borderWidth: 1, borderColor: c.control,
    paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8,
  } as const;
  return onPress ? (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityState={{ expanded: open }} onPress={onPress} style={style}>
      {content}
    </PressableScale>
  ) : <View style={style}>{content}</View>;
}

function FieldRow({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 2 }}><Label text={label} required={required} /></View>
      <View style={{ flex: 3, minWidth: 0 }}>{children}</View>
    </View>
  );
}

type Picker = 'suggestions' | 'category' | 'method' | 'amountType' | 'schedule';

/** Mount with a fresh `key` each time it opens so the fields start from `existing`. */
export function CommitmentSheet({ visible, existing, currentBalance = null, onClose, onSave, onDelete }: Props) {
  const { c } = useTheme();
  const today = useToday();
  const { data: categories } = useCategories();
  const { data: methods } = usePaymentMethods();
  const reliefs = useMemo(() => resolveTaxData(Number(today.slice(0, 4))).data.reliefs, [today]);

  const [name, setName] = useState(existing?.name ?? '');
  const [amountText, setAmountText] = useState(existing ? senToInput(existing.amount) : '');
  const [billDayText, setBillDayText] = useState(existing?.billDayOfMonth?.toString() ?? '');
  const [dayText, setDayText] = useState(existing ? String(existing.dayOfMonth) : '');
  const [kind, setKind] = useState<CommitmentKind>(existing?.kind ?? 'bill');
  const [active, setActive] = useState(existing?.active ?? true);
  const [categoryId, setCategoryId] = useState<number | null>(
    existing ? existing.categoryId : (categories.find((cat) => cat.name === 'Bil')?.id ?? null),
  );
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
  const [moreOpen, setMoreOpen] = useState(existing !== null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isLoan = kind === 'loan';
  /** Loans are always a fixed payment, so the fixed / changes-monthly choice only applies to the rest. */
  const isVariable = variable && !isLoan;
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
  const day = /^\d{1,2}$/.test(dayText.trim()) ? Number(dayText) : NaN;
  const datesOk =
    (!hasStart || isValidDate(startsOn)) && (!hasEnd || isValidDate(endsOn)) && (!hasStart || !hasEnd || endsOn >= startsOn);
  const billDay = billDayText.trim() === '' ? null : Number(billDayText);
  const billDayValid = billDay === null || (Number.isInteger(billDay) && billDay >= 1 && billDay <= 31);
  const valid = billDayValid && name.trim() !== '' && amount !== null && amount > 0 && day >= 1 && day <= 31 && loanValid && datesOk;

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
      existing?.loanBalance != null && balance === startBalance && rate === existing.loanRatePct;
    return {
      loanType,
      loanBalance: unchanged ? existing!.loanBalance : balance,
      loanBalanceDate: balance === null ? null : unchanged ? existing!.loanBalanceDate : today,
      loanOriginal: original,
      loanRatePct: rate,
      loanStart: schedule === 'none' ? null : schedule === 'start' ? loanStart : startFromCycle(cycle, day, today),
    };
  }

  const field = {
    height: controlHeight,
    borderRadius: radius.control,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.control,
    paddingHorizontal: 14,
    color: c.text,
    fontFamily: fontFamily.medium,
    fontSize: 16,
  } as const;

  const nameField = (
    <FieldRow label={t('commitments.name')} required>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <TextInput accessibilityLabel={t('commitments.name')} value={name} onChangeText={setName}
          placeholder={t('addflow.namePlaceholder')} placeholderTextColor={c.muted} style={[field, { flex: 1, minWidth: 0 }]} />
        {existing === null || isLoan ? (
          <PressableScale accessibilityRole="button" accessibilityLabel={t('addflow.suggestions')}
            onPress={() => setPicker('suggestions')}
            style={{ width: 44, height: 44, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft }}>
            <Ionicons name="color-wand-outline" size={22} color={c.accentInk} />
          </PressableScale>
        ) : null}
      </View>
    </FieldRow>
  );
  const billDayField = (
    <FieldRow label={`${t('addflow.billDay')} (${t('bill.optional')})`}>
      <TextInput accessibilityLabel={t('addflow.billDay')} value={billDayText}
        onChangeText={(text) => setBillDayText(sanitizeNumber(text, 0))}
        keyboardType="number-pad" maxLength={2} placeholder={t('addflow.selectDay')} placeholderTextColor={c.muted} style={field} />
    </FieldRow>
  );
  const dayField = (
    <FieldRow label={t('addflow.dueDay')} required>
      <TextInput accessibilityLabel={t('commitments.day')} value={dayText}
        onChangeText={(text) => setDayText(sanitizeNumber(text, 0))}
        keyboardType="number-pad" maxLength={2} placeholder={t('addflow.selectDay')} placeholderTextColor={c.muted} style={field} />
    </FieldRow>
  );
  const selectedCategory = categories.find((cat) => cat.id === categoryId);
  const selectedMethod = methods.find((method) => method.id === methodId);
  const categoryIcon = (category: (typeof categories)[number]) => {
    const look = categoryLook(category.name, category.icon);
    return <Ionicons name={look.icon} size={18} color={look.color} />;
  };
  const methodIcon = (method: (typeof methods)[number]) => (
    <MethodBadge name={method.name} kind={method.kind} size={20} color={c.text} />
  );
  const categoryBlock = (
    <SelectRow label={t('addflow.category')} value={selectedCategory?.name ?? '-'}
      leading={selectedCategory ? categoryIcon(selectedCategory) : null}
      open={picker === 'category'} onPress={() => setPicker('category')} />
  );
  const methodBlock = (
    <SelectRow label={t('method.field')} value={selectedMethod ? methodLabel(selectedMethod.name) : t('methods.noMethod')}
      leading={selectedMethod ? methodIcon(selectedMethod) : null}
      open={picker === 'method'} onPress={() => setPicker('method')} />
  );
  const reliefBlock = (
    <ReliefPicker sideBySide reliefs={reliefs} value={reliefId} onChange={setReliefId} />
  );
  // Start and end are optional; each is a labelled row with a "Set date" button until a date is chosen.
  const dateRow = (label: string, on: boolean, setOn: (v: boolean) => void, value: string, setValue: (v: string) => void) => (
    <FieldRow label={`${label} (${t('bill.optional')})`}>
      {on ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <DateField label={label} value={value} onChange={setValue} />
          <Chip compact label={t('bill.clearDate')} accessibilityLabel={`${t('bill.clearDate')} ${label}`} onPress={() => setOn(false)} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row' }}>
          <Chip icon="calendar-outline" label={t('bill.setDate')} accessibilityLabel={`${t('bill.setDate')} ${label}`} onPress={() => setOn(true)} />
        </View>
      )}
    </FieldRow>
  );
  const datesBlock = (
    <View style={{ gap: 14 }}>
      {dateRow(t('bill.startDate'), hasStart, setHasStart, startsOn, setStartsOn)}
      {dateRow(t('bill.endDate'), hasEnd, setHasEnd, endsOn, setEndsOn)}
      {hasStart && hasEnd && !datesOk ? <AppText variant="small" tone="negative">{t('bill.endBeforeStart')}</AppText> : null}
      <AppText variant="small" tone="muted">{t('bill.datesHint')}</AppText>
    </View>
  );
  // A bill that changes every month can't be recorded for you: its amount is only known when paid.
  const autoRow = isVariable ? null : (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyStrong">{t('commitments.auto')}</AppText>
        <AppText variant="small" tone="muted">{t('commitments.autoHint')}</AppText>
      </View>
      <Toggle accessibilityLabel={t('commitments.auto')} value={auto} onValueChange={setAuto} />
    </View>
  );

  const flow: Flow = isLoan ? 'loan' : kind === 'subscription' ? 'other' : 'bill';
  const flowTone = flow === 'bill' ? c.accent : flow === 'loan' ? c.positive : c.negative;
  const choosing = step === 'choose';
  const chooseFlow = (f: Flow) => {
    if (FLOW_KIND[f] !== kind) setName('');
    setKind(FLOW_KIND[f]);
    setVariable(false);
    setStep('form');
  };

  const moreOptions = (
    <View style={{ borderRadius: radius.control, borderWidth: 1, borderColor: c.control, backgroundColor: c.surface }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('addflow.more')}
        accessibilityState={{ expanded: moreOpen }}
        onPress={() => setMoreOpen((v) => !v)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyStrong">{t('addflow.more')}</AppText>
          <AppText variant="small" tone="muted">{t('addflow.moreHint')}</AppText>
        </View>
        <Ionicons name={moreOpen ? 'chevron-up' : 'chevron-down'} size={20} color={c.muted} />
      </Pressable>
      {moreOpen ? (
        <Reveal style={{ gap: 16, padding: 14, paddingTop: 2 }}>
          {methodBlock}
          {reliefBlock}
          {autoRow}
        </Reveal>
      ) : null}
    </View>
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
              const cat = categories.find((item) => item.name === brand.category);
              if (cat) setCategoryId(cat.id);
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
              const cat = categories.find((item) => item.name === brand.category);
              if (cat) setCategoryId(cat.id);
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
  };
  const pickerOptions = (dismiss: () => void) => {
    if (picker === 'suggestions') return suggestions(dismiss);
    const options = picker === 'category' ? categories.map((cat) => ({
      key: cat.id, label: cat.name, accessibilityLabel: `Bill category ${cat.name}`, icon: categoryIcon(cat),
      selected: cat.id === categoryId, select: () => setCategoryId(cat.id),
    })) : picker === 'method' ? methods.map((method) => ({
      key: method.id, label: methodLabel(method.name), accessibilityLabel: `Bill method ${method.name}`, icon: methodIcon(method),
      selected: method.id === methodId, select: () => setMethodId(method.id),
    })) : picker === 'amountType' ? ([false, true] as const).map((value) => ({
      key: String(value), label: t(value ? 'commitments.type.variable' : 'commitments.type.fixed'),
      hint: t(value ? 'commitments.type.variableHint' : 'commitments.type.fixedHint'),
      selected: variable === value, select: () => setVariable(value),
    })) : (['none', 'start', 'cycle'] as const).map((value) => ({
      key: value, label: t(`loans.schedule.${value}`), selected: schedule === value, select: () => setSchedule(value),
    }));
    return (
      <View style={{ gap: 4 }}>
        {options.map((option) => (
          <PressableScale key={option.key} accessibilityRole="button"
            accessibilityLabel={'accessibilityLabel' in option ? option.accessibilityLabel : option.label}
            accessibilityState={{ selected: option.selected }}
            onPress={() => { option.select(); dismiss(); }}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.control, backgroundColor: option.selected ? c.accentSoft : c.surface }}>
            {'icon' in option ? option.icon : null}
            <View style={{ flex: 1 }}>
              <AppText variant="body">{option.label}</AppText>
              {'hint' in option ? <AppText variant="small" tone="muted">{option.hint}</AppText> : null}
            </View>
            {option.selected ? <Ionicons name="checkmark" size={18} color={c.accent} /> : null}
          </PressableScale>
        ))}
      </View>
    );
  };

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <TintDisc icon={FLOW_ICON[flow]} tone={flowTone} size={56} />
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="section">{t(`addflow.${flow}.title`)}</AppText>
        <AppText variant="small" tone="muted">{t(`addflow.${flow}.sub`)}</AppText>
      </View>
    </View>
  );

  const chooser = (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.card, backgroundColor: c.accentSoft }}>
        <TintDisc icon="document-text-outline" tone={c.accent} size={52} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyStrong">{t('addflow.choose.title')}</AppText>
          <AppText variant="small" tone="muted">{t('addflow.choose.sub')}</AppText>
        </View>
      </View>
      {FLOWS.map((f) => {
        const tone = f === 'bill' ? c.accent : f === 'loan' ? c.positive : c.negative;
        return (
          <PressableScale
            key={f}
            accessibilityRole="button"
            accessibilityLabel={`${t(`addflow.${f}.title`)}. ${t(`addflow.${f}.desc`)}`}
            onPress={() => chooseFlow(f)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.card, backgroundColor: `${tone}14`, borderWidth: 1, borderColor: `${tone}33` }}
          >
            <TintDisc icon={FLOW_ICON[f]} tone={tone} size={56} />
            <View style={{ flex: 1, gap: 4 }}>
              <AppText variant="bodyStrong">{t(`addflow.${f}.title`)}</AppText>
              <AppText variant="small" tone="muted">{t(`addflow.${f}.desc`)}</AppText>
            </View>
            <Ionicons name="chevron-forward" size={20} color={c.text} />
          </PressableScale>
        );
      })}
    </View>
  );

  const footer = choosing ? undefined : (
    <View style={{ gap: 8 }}>
      {error ? (
        <AppText variant="small" tone="negative">
          {error}
        </AppText>
      ) : null}
      {!billDayValid ? (
        <AppText variant="small" tone="negative">{t('addflow.billDayInvalid')}</AppText>
      ) : null}
      {!valid && billDayValid && loanValid ? (
        <AppText variant="small" tone="muted">
          {name.trim() === '' ? t('commitments.need.name') : amount === null || amount <= 0 ? t('commitments.need.amount') : t('commitments.need.day')}
        </AppText>
      ) : null}
      <Button
        title={existing ? t('common.save') : t(`addflow.save.${flow}`)}
        disabled={!valid || busy}
        onPress={() =>
          run(() =>
            onSave({
              name: name.trim(), amount: amount ?? 0, dayOfMonth: day, billDayOfMonth: billDay, kind, active,
              categoryId, paymentMethodId: methodId, reliefId, autoRecord: auto && !isVariable, variable: isVariable,
              startDate: existing?.startDate ?? today,
              startsOn: hasStart ? startsOn : null, endsOn: hasEnd ? endsOn : null,
              ...loanFields(),
            }),
          )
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
        visible={visible}
        title={existing ? t('commitments.edit') : t(choosing ? 'commitments.add' : `addflow.screen.${flow}`)}
        onClose={onClose}
        onBack={!existing && !choosing ? () => setStep('choose') : undefined}
        footer={footer}
      >
        {choosing ? chooser : (
          <View style={{ gap: 18, padding: 16, borderRadius: radius.card, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
            {header}
            {isLoan ? (
              <>
                <Section title={t('loans.sec.about')}>
                  {nameField}
                  {categoryBlock}
                </Section>
                <Section title={t('loans.sec.amounts')}>
                  <AmountInput plain sideBySide required label={t('loans.payment')} value={amountText} onChange={(text) => setAmountText(text)} />
                  <AmountInput plain sideBySide label={t('loans.balance')} value={balanceText} onChange={(text) => setBalanceText(text)} />
                  <AmountInput plain sideBySide label={t('loans.original')} value={originalText} onChange={(text) => setOriginalText(text)} />
                  <FieldRow label={t('loans.rate')}>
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
                </Section>
                <Section title={t('loans.sec.schedule')}>
                  {billDayField}
                  {dayField}
                  {billDay !== null && billDay > day ? <AppText variant="small" tone="muted">{t('addflow.billDayHint')}</AppText> : null}
                  <View style={{ gap: 8 }}>
                    <SelectRow label={t('loans.schedule')} value={t(`loans.schedule.${schedule}`)}
                      open={picker === 'schedule'} onPress={() => setPicker('schedule')} />
                    {schedule === 'start' ? (
                      <>
                        <FieldRow label={t('loans.startDate')}>
                          <DateField label={t('loans.startDate')} value={loanStart} onChange={setLoanStart} />
                        </FieldRow>
                        {isValidDate(loanStart) && instalmentNumber({ loanStart }, today) !== null ? (
                          <AppText variant="small" tone="muted">{t('loans.instalmentNo', { n: instalmentNumber({ loanStart }, today)! })}</AppText>
                        ) : null}
                      </>
                    ) : null}
                    {schedule === 'cycle' ? (
                      <>
                        <FieldRow label={t('loans.cycleNo')}>
                          <TextInput
                            accessibilityLabel={t('loans.cycleNo')}
                            value={cycleText}
                            onChangeText={(text) => setCycleText(sanitizeNumber(text, 0))}
                            keyboardType="number-pad"
                            maxLength={3}
                            placeholder="1"
                            placeholderTextColor={c.muted}
                            style={field}
                          />
                        </FieldRow>
                        <AppText variant="small" tone="muted">{t('loans.cycleHint')}</AppText>
                      </>
                    ) : null}
                  </View>
                </Section>
                {datesBlock}
                {moreOptions}
              </>
            ) : (
              <>
                {nameField}
                {categoryBlock}
                <SelectRow label={t('addflow.amountType')} value={t(variable ? 'commitments.type.variable' : 'commitments.type.fixed')}
                  open={picker === 'amountType'} onPress={() => setPicker('amountType')} />
                <AmountInput plain sideBySide required label={t(variable ? 'commitments.estimate' : 'common.amount')} value={amountText} onChange={(text) => setAmountText(text)} />
                {billDayField}
                {dayField}
                {billDay !== null && billDay > day ? <AppText variant="small" tone="muted">{t('addflow.billDayHint')}</AppText> : null}
                <SelectRow label={t('addflow.repeat')} value={t('addflow.monthly')} />
                {datesBlock}
                {moreOptions}
              </>
            )}
            {existing ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <AppText variant="bodyStrong">{t('commitments.active')}</AppText>
                <Toggle accessibilityLabel={t('commitments.active')} value={active} onValueChange={setActive} />
              </View>
            ) : null}
          </View>
        )}
      </Sheet>
      <Sheet visible={visible && picker !== null} title={picker ? pickerTitles[picker] : ''}
        onClose={() => setPicker(null)}>
        {pickerOptions}
      </Sheet>
    </>
  );
}
