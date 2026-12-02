import { RecurringIconBadge } from '@/ui/RecurringIconBadge';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, TextInput, View, type TextStyle } from 'react-native';
import { LATEST_TAX_YEAR } from '@/data/tax';
import { addDays, dayLabel, dayMonth, longDate, monthKey, monthLabel, shiftMonth } from '@/domain/dates';
import { periodEnd, periodKey, periodLabel, periodStart } from '@/domain/budgetPeriod';
import { billEstimate } from '@/domain/bills';
import { loanBalance, nextPayment } from '@/domain/loanTracker';
import { formatRM } from '@/domain/money';
import { brandForBill, brandForNote } from '@/domain/brandLookup';
import { pendingBills, type PendingBill } from '@/domain/pendingBills';
import {
  activeFilterCount, EMPTY_FILTERS, filterExpenses, type SpendingFilters,
} from '@/domain/spendingFilter';
import { groupByDay } from '@/domain/summary';
import type { Category, Commitment, Expense, PaymentMethod } from '@/domain/types';
import { MarkPaidSheet } from '@/features/commitments/MarkPaidSheet';
import { consumeCategoryShortcut } from '@/features/spending/categoryShortcut';
import { useCategories } from '@/hooks/useCategories';
import { useData } from '@/hooks/DataProvider';
import { useCommitments } from '@/hooks/useCommitments';
import { useExpenses } from '@/hooks/useExpenses';
import { usePaymentMethods } from '@/hooks/usePaymentMethods';
import { useShowPending } from '@/hooks/useShowPending';
import { useToday } from '@/hooks/useToday';
import { methodLabel } from '@/i18n/content';
import { t } from '@/i18n/t';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { MethodBadge } from '@/ui/MethodBadge';
import { confirmDelete } from '@/ui/confirm';
import { EmptyState } from '@/ui/EmptyState';
import { BrandBadge } from '@/ui/BrandBadge';
import { IconBadge } from '@/ui/IconBadge';
import { Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { SwipeRow } from '@/ui/SwipeRow';
import { CATEGORY_ICONS, categoryLook, cardRadius, categoryTint, controlHeight, elevation, fontFamily, marineGradient, radius, space, statusStyle } from '@/ui/theme';
import { useTheme } from '@/ui/useTheme';

type Item =
  | { type: 'header'; key: string; label: string; total: number }
  | { type: 'row'; key: string; expense: Expense }
  | { type: 'pending'; key: string; bill: PendingBill };

const RELIEFS = LATEST_TAX_YEAR.reliefs;
const NO_WEB_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as TextStyle;

/** A payday cycle is named after the month it ends in (30 Sep - 29 Oct is October), since that pay covers that month. */
const namedMonth = (key: string, startDay: number) => (startDay === 1 ? key : monthKey(periodEnd(key, startDay)));

/** "1 Oct - 31 Oct" for the period, even for a calendar month (periodLabel alone gives just the month name there). */
const rangeLabel = (key: string, startDay: number) =>
  startDay === 1 ? `${dayMonth(`${key}-01`)} - ${dayMonth(periodEnd(key, 1))}` : periodLabel(key, startDay);

/** A scheduled payment displayed alongside real spending on its due date. */
const PendingRow = memo(function PendingRow({ bill, amount, today, onPay }: { bill: PendingBill; amount: number; today: string; onPay: (b: PendingBill) => void }) {
  const { c } = useTheme();
  const { commitment: item, dueDate, overdue } = bill;
  const customIcon = CATEGORY_ICONS.find((icon) => icon === item.icon);
  const brand = customIcon ? null : brandForBill(item.name, item.kind, item.loanType);
  const dueToday = dueDate === today;
  const accent = overdue ? c.negative : dueToday ? c.warning : c.accent;
  const upcoming = !overdue && !dueToday;
  const status = t(overdue ? 'spending.pendingLate' : dueToday ? 'commitments.dueToday' : 'spending.pendingUpcoming');
  return (
    <Pressable testID="pending-row" accessibilityRole="button"
      accessibilityLabel={t('spending.recordCycle', { name: item.name, date: longDate(dueDate), status })}
      onPress={() => onPay(bill)}
      style={{
        backgroundColor: upcoming ? c.accentSoft : c.surface, borderRadius: radius.control + 2, paddingHorizontal: 12, paddingVertical: 8, minHeight: 58,
        flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1,
        borderColor: upcoming ? c.accent + '66' : accent, borderLeftWidth: 3, borderLeftColor: accent,
      }}
    >
      {customIcon ? (
        <RecurringIconBadge icon={customIcon} size={34} />
      ) : brand ? (
        <BrandBadge {...brand} size={34} testID={`brand-${brand.id}`} />
      ) : (
        <IconBadge icon="time-outline" color={accent} size={34} />
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <AppText testID="pending-name" variant="bodyStrong" numberOfLines={1}>{item.name}</AppText>
        <View style={{ alignSelf: 'flex-start', backgroundColor: upcoming ? c.accent : accent + '22', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 }}>
          <AppText variant="smallStrong" color={upcoming ? c.onAccent : accent}>{status}</AppText>
        </View>
      </View>
      <AppText variant="bodyStrong" tone="muted">{item.variable ? '~' : ''}{formatRM(amount)}</AppText>
      <Ionicons name="chevron-forward" size={18} color={accent} accessible={false} />
    </Pressable>
  );
});

const Row = memo(function Row({
  expense, category, method, onOpen, onDelete,
}: {
  expense: Expense;
  category: Category | undefined;
  method: PaymentMethod | null;
  onOpen: (e: Expense) => void;
  onDelete: (e: Expense) => void;
}) {
  const { c, scheme } = useTheme();
  const name = category?.name ?? '';
  const tint = categoryTint(name, scheme);
  const look = categoryLook(name, category?.icon);
  const brand = useMemo(() => brandForNote(expense.note), [expense.note]);
  const accent = { bg: c.accentSoft, ink: c.accentInk };
  const warn = statusStyle('tight', scheme);
  const tagged = expense.reliefId !== null;
  const needsReceipt = tagged && RELIEFS.find((r) => r.id === expense.reliefId)?.requiresReceipt === true && !expense.receiptUri;
  const pill = (colors: { bg: string; ink: string }, text: string) => (
    <View style={{ backgroundColor: colors.bg, borderRadius: radius.xs, paddingHorizontal: 7, paddingVertical: 1 }}>
      <AppText variant="small" color={colors.ink}>
        {text}
      </AppText>
    </View>
  );
  return (
    <SwipeRow onDelete={() => onDelete(expense)}>
      <Pressable
        accessibilityRole="button"
        onPress={() => onOpen(expense)}
        style={{
          // The rounded corners come from SwipeRow, so the hidden Delete action never shows at the edges.
          backgroundColor: c.surface,
          paddingHorizontal: 14,
          paddingVertical: 8,
          minHeight: 58,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        {brand ? <BrandBadge {...brand} size={34} testID={`brand-${brand.id}`} /> : <IconBadge icon={look.icon} color={look.color} size={34} />}
        <View style={{ flex: 1, gap: 3 }}>
          <AppText testID="spending-note" variant="bodyStrong" numberOfLines={1}>
            {expense.note || name}
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            {expense.note ? pill(tint, name) : null}
            {method ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <MethodBadge name={method.name} kind={method.kind} size={16} color={c.muted} />
                <AppText variant="small" tone="muted">
                  {method.name}
                </AppText>
              </View>
            ) : null}
            {tagged ? pill(accent, t('spending.badge.relief')) : null}
            {needsReceipt ? pill(warn, t('tax.missingReceipt')) : null}
          </View>
        </View>
        {/* Money out, in red-orange like the reference design. */}
        <AppText variant="bodyStrong" tone="negative">{formatRM(expense.amount)}</AppText>
      </Pressable>
    </SwipeRow>
  );
});

export default function Spending() {
  const { c, scheme } = useTheme();
  const today = useToday();
  const { profile } = useData();
  const startDay = profile.spendingStartDay;
  // The "month" here has its own start day (More > Settings), apart from the salary day; 1 is the calendar month.
  const thisMonth = periodKey(today, startDay);
  const [month, setMonth] = useState(thisMonth);
  const [filters, setFilters] = useState<SpendingFilters>(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  useFocusEffect(useCallback(() => {
    const categoryId = consumeCategoryShortcut();
    if (categoryId === null) return;
    setFilters({ ...EMPTY_FILTERS, categoryId });
    setMonth(thisMonth);
  }, [thisMonth]));
  const { data: expenses, remove } = useExpenses();
  const { payBill } = useData();
  const { data: commitments } = useCommitments();
  const [showPending, setShowPending] = useShowPending();
  const [pay, setPay] = useState<{ bill: PendingBill | null; nonce: number }>({ bill: null, nonce: 0 });
  const { data: categories } = useCategories();
  const { data: methods } = usePaymentMethods();

  const filterCount = activeFilterCount(filters);
  const inMonth = useMemo(() => expenses.filter((e) => periodKey(e.date, startDay) === month), [expenses, month, startDay]);
  const visible = useMemo(
    () => filterExpenses(inMonth, filters, { categories, methods, reliefs: RELIEFS }),
    [inMonth, filters, categories, methods],
  );
  const lastPayableDay = addDays(`${shiftMonth(monthKey(today), 2)}-01`, -1);
  const lastPeriod = showPending ? periodKey(lastPayableDay, startDay) : thisMonth;
  const pending = useMemo(() => {
    if (!showPending || filters.taggedOnly || filters.missingReceipt) return [];
    const text = filters.text.trim().toLowerCase();
    const from = periodStart(month, startDay);
    const end = periodEnd(month, startDay);
    const fallbackCategory = categories.find((cat) => cat.name === 'Bil')?.id
      ?? categories.find((cat) => cat.name === 'Lain-lain')?.id ?? categories[0]?.id ?? 1;
    return pendingBills({ commitments, expenses, today, from, through: end < lastPayableDay ? end : lastPayableDay })
      .filter(({ commitment }) =>
        (filters.categoryId === null || (commitment.categoryId ?? fallbackCategory) === filters.categoryId)
        && (filters.paymentMethodId === null || commitment.paymentMethodId === filters.paymentMethodId)
        && (text === '' || commitment.name.toLowerCase().includes(text)));
  }, [showPending, month, startDay, lastPayableDay, filters, commitments, expenses, today, categories]);
  const items = useMemo<Item[]>(() => {
    const actual = new Map(groupByDay(visible).map((group) => [group.date, group]));
    const scheduled = new Map<string, PendingBill[]>();
    for (const bill of pending) {
      const day = scheduled.get(bill.dueDate) ?? [];
      day.push(bill);
      scheduled.set(bill.dueDate, day);
    }
    const dates = [...new Set([...actual.keys(), ...scheduled.keys()])].sort((a, b) => b.localeCompare(a));
    return dates.flatMap((date): Item[] => {
      const group = actual.get(date);
      return [
        { type: 'header', key: 'h-' + date, label: dayLabel(date, today), total: group?.total ?? -1 },
        ...(group?.items ?? []).map((expense): Item => ({ type: 'row', key: 'e-' + expense.id, expense })),
        ...(scheduled.get(date) ?? []).map((bill): Item => ({ type: 'pending', key: `p-${bill.commitment.id}-${bill.dueDate}`, bill })),
      ];
    });
  }, [visible, today, pending]);
  const categoryById = useMemo(() => new Map(categories.map((cat) => [cat.id, cat])), [categories]);
  const filterCategory = filters.categoryId !== null ? categoryById.get(filters.categoryId) : undefined;
  const methodById = useMemo(() => new Map(methods.map((m) => [m.id, m])), [methods]);
  const narrowed = filterCount > 0 || filters.text.trim() !== '';

  const open = useCallback((e: Expense) => {
    if (e.id > 0) router.push({ pathname: '/add-expense', params: { id: String(e.id) } });
  }, []);
  const del = useCallback(async (e: Expense) => {
    const name = e.note || categoryById.get(e.categoryId)?.name || '';
    const ok = await confirmDelete(
      t('confirm.deleteSpending'),
      t('confirm.deleteSpendingBody', { name, amount: formatRM(e.amount) }),
      t('common.delete'),
      t('common.cancel'),
    );
    if (ok) remove(e.id).catch(() => {});
  }, [remove, categoryById]);
  const set = (patch: Partial<SpendingFilters>) => setFilters((f) => ({ ...f, ...patch }));

  const billEstimateFor = useCallback((c: Commitment) => billEstimate(c, expenses), [expenses]);

  // Stable, so scrolling and typing in search don't re-render rows that haven't changed.
  const renderItem = useCallback(
    ({ item }: { item: Item }) =>
      item.type === 'header' ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingHorizontal: 4 }}>
          <AppText variant="eyebrow" tone="muted">
            {item.label}
          </AppText>
          {item.total >= 0 ? (
            <AppText variant="smallStrong" tone="muted">
              {formatRM(item.total)}
            </AppText>
          ) : null}
        </View>
      ) : item.type === 'pending' ? (
        <PendingRow
          bill={item.bill}
          amount={billEstimateFor(item.bill.commitment)}
          today={today}
          onPay={(b) => setPay((p) => ({ bill: b, nonce: p.nonce + 1 }))}
        />
      ) : (
        <Row
          expense={item.expense}
          category={categoryById.get(item.expense.categoryId)}
          method={item.expense.paymentMethodId === null ? null : methodById.get(item.expense.paymentMethodId) ?? null}
          onOpen={open}
          onDelete={del}
        />
      ),
    [categoryById, methodById, open, del, billEstimateFor, today],
  );

  return (
    <Screen scroll={false} fab>
      <View style={{ gap: 12, paddingHorizontal: space.pad, paddingBottom: 8 }}>
        <LinearGradient
          testID="month-tile"
          colors={marineGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ borderRadius: cardRadius(), paddingHorizontal: 14, paddingVertical: 8 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('spending.prevMonth')}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => setMonth((m) => shiftMonth(m, -1))}
            >
              <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
            </Pressable>
            <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'center', columnGap: 12, rowGap: 2 }}>
              <AppText variant="section" color="#FFFFFF">{monthLabel(namedMonth(month, startDay))}</AppText>
              <AppText testID="month-range" variant="smallStrong" color="#D5E6F3">
                {rangeLabel(month, startDay)}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('spending.nextMonth')}
              accessibilityState={{ disabled: month >= lastPeriod }}
              disabled={month >= lastPeriod}
              onPress={() => setMonth((m) => m < lastPeriod ? shiftMonth(m, 1) : m)}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: month >= lastPeriod ? 0.3 : 1 }}
            >
              <Ionicons name="chevron-forward" size={24} color="#FFFFFF" />
            </Pressable>
          </View>
        </LinearGradient>

        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <View
            style={[
              { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, height: controlHeight, borderRadius: radius.control, backgroundColor: c.surface, paddingLeft: 14 },
              elevation(scheme),
            ]}
          >
          <Ionicons name="search" size={18} color={c.muted} />
          <TextInput
            accessibilityLabel={t('spending.search')}
            value={filters.text}
            onChangeText={(text) => set({ text })}
            placeholder={t('spending.search')}
            placeholderTextColor={c.muted}
            autoCapitalize="none"
            style={{
              flex: 1,
              minWidth: 0,
              height: controlHeight,
              paddingRight: 14,
              color: c.text,
              fontFamily: fontFamily.medium,
              fontSize: 16,
              ...NO_WEB_OUTLINE,
            }}
          />
          </View>
          <View style={{ flexShrink: 0 }}>
            <Button
              title={filterCount > 0 ? t('spending.filtersCount', { count: filterCount }) : t('spending.filters')}
              variant="secondary"
              onPress={() => setFiltersOpen(true)}
            />
          </View>
        </View>
        {filterCategory ? (
          <View style={{ flexDirection: 'row' }}>
            <Chip
              compact
              selected
              icon="close-circle"
              color={categoryLook(filterCategory.name, filterCategory.icon).color}
              label={filterCategory.name}
              accessibilityLabel={t('spending.allCategories', { name: filterCategory.name })}
              onPress={() => set({ categoryId: null })}
            />
          </View>
        ) : null}
        {narrowed && inMonth.length > 0 ? (
          <AppText variant="small" tone="muted">
            {t('spending.showing', { count: visible.length, total: inMonth.length })}
          </AppText>
        ) : null}
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={items}
        keyExtractor={(item) => item.key}
        // Long months stay smooth: draw a screenful first, then render ahead in small batches so fast
        // scrolling doesn't outrun the list. Rows aren't detached when off screen: on Android that left
        // blank, cut-off rows at the bottom while scrolling.
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        updateCellsBatchingPeriod={30}
        windowSize={15}
        contentContainerStyle={{ gap: 8, paddingHorizontal: space.pad, paddingBottom: 48 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <EmptyState
            icon={narrowed && inMonth.length > 0 ? 'search' : 'receipt-outline'}
            text={narrowed && inMonth.length > 0 ? t('spending.noMatch') : t('expense.none')}
          />
        }
        renderItem={renderItem}
      />

      <MarkPaidSheet
        key={`pay-${pay.nonce}`}
        visible={pay.bill !== null}
        bill={pay.bill?.commitment ?? null}
        suggested={pay.bill ? nextPayment(pay.bill.commitment, loanBalance(pay.bill.commitment, expenses)) : null}
        dueDate={pay.bill?.dueDate ?? null}
        today={today}
        startDay={profile.budgetStartDay}
        onClose={() => setPay((p) => ({ ...p, bill: null }))}
        onConfirm={async (amount, date, paymentMethodId, receiptUri) => {
          if (pay.bill) await payBill(pay.bill.commitment, pay.bill.dueDate, { amount, date, paymentMethodId, receiptUri });
        }}
      />

      <Sheet visible={filtersOpen} title={t('spending.filters')} onClose={() => setFiltersOpen(false)}>
        <View style={{ gap: 12 }}>
          <AppText variant="smallStrong">{t('common.category')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip
              label={t('spending.all')}
              accessibilityLabel={`Filter category ${t('spending.all')}`}
              selected={filters.categoryId === null}
              onPress={() => set({ categoryId: null })}
            />
            {categories.map((cat) => (
              <Chip
                key={cat.id}
                label={cat.name}
                icon={categoryLook(cat.name, cat.icon).icon}
                color={categoryLook(cat.name, cat.icon).color}
                accessibilityLabel={`Filter category ${cat.name}`}
                selected={filters.categoryId === cat.id}
                onPress={() => set({ categoryId: cat.id })}
              />
            ))}
          </View>
          <AppText variant="smallStrong">{t('method.field')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip
              label={t('spending.all')}
              accessibilityLabel={`Filter method ${t('spending.all')}`}
              selected={filters.paymentMethodId === null}
              onPress={() => set({ paymentMethodId: null })}
            />
            {methods.map((m) => (
              <Chip
                key={m.id}
                label={methodLabel(m.name)}
                accessibilityLabel={`Filter method ${m.name}`}
                leading={<MethodBadge name={m.name} kind={m.kind} size={20} color={filters.paymentMethodId === m.id ? c.onAccent : c.text} />}
                selected={filters.paymentMethodId === m.id}
                onPress={() => set({ paymentMethodId: m.id })}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip label={t('spending.taggedOnly')} selected={filters.taggedOnly} onPress={() => set({ taggedOnly: !filters.taggedOnly })} />
            <Chip label={t('spending.showPending')} selected={showPending} onPress={() => setShowPending(!showPending)} />
            <Chip label={t('spending.missingReceipt')} selected={filters.missingReceipt} onPress={() => set({ missingReceipt: !filters.missingReceipt })} />
          </View>
          <Button title={t('spending.clear')} variant="secondary" onPress={() => setFilters((f) => ({ ...EMPTY_FILTERS, text: f.text }))} />
        </View>
      </Sheet>
    </Screen>
  );
}
