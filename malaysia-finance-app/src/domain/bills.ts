import { daysUntil, nextScheduledDue, occurrencesPerYear, previousScheduledDue, shiftDue, type Recurrence } from './commitments';
import { periodKey } from './budgetPeriod';
import { addDays, daysInMonth, monthKey } from './dates';
import type { Commitment, Expense } from './types';

const pad = (n: number) => n.toString().padStart(2, '0');

/** The latest due date on or before `today` (short months use their last day). */
export function previousDueDate(dayOfMonth: number, today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const thisMonth = Math.min(dayOfMonth, daysInMonth(y, m));
  if (thisMonth <= d) return `${y}-${pad(m)}-${pad(thisMonth)}`;
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  return `${py}-${pad(pm)}-${pad(Math.min(dayOfMonth, daysInMonth(py, pm)))}`;
}

/** Maps each deadline to its statement month, even when a short month clamps both days. */
export function billDateForDueDate(
  schedule: Recurrence & Pick<Commitment, 'billDayOfMonth' | 'billLeadDays'>,
  dueDate: string,
): string | null {
  if (schedule.frequency === 'daily') return dueDate;
  if (schedule.frequency === 'weekly' || schedule.frequency === 'yearly') {
    return schedule.billLeadDays == null ? null : addDays(dueDate, -schedule.billLeadDays);
  }
  const { billDayOfMonth, dayOfMonth } = schedule;
  if (billDayOfMonth === null) return null;
  const statementMonthEnd = billDayOfMonth > dayOfMonth ? addDays(`${monthKey(dueDate)}-01`, -1) : dueDate;
  return previousDueDate(billDayOfMonth, statementMonthEnd);
}

export function isBillReleased(schedule: Parameters<typeof billDateForDueDate>[0], dueDate: string, date: string): boolean {
  const billDate = billDateForDueDate(schedule, dueDate);
  return billDate === null || date >= billDate;
}

export type BillState = 'paused' | 'upcoming' | 'due' | 'overdue' | 'paid' | 'ended';

/** A monthly obligation stays in the same cycle when its due day changes. */
export function billCycleKey(schedule: Pick<Commitment, 'frequency'>, due: string): string {
  return (schedule.frequency ?? 'monthly') === 'monthly' ? monthKey(due) : due;
}
export type BillStatus = {
  state: BillState;
  /** The due date the state is about (the unpaid one for due/overdue, the next one otherwise). */
  dueDate: string;
  /** Days late for overdue, days until the due date for upcoming/paid/paused, 0 for due. */
  days: number;
};

/**
 * Where a bill stands today. `paidDueDates` are the due dates that already have their spending recorded.
 * Due dates before the schedule's tracking start are ignored.
 */
export function billStatus(i: { commitment: Commitment; today: string; paidDueDates: Iterable<string> }): BillStatus {
  const { commitment: c, today } = i;
  const paid = new Set([...i.paidDueDates].map((due) => billCycleKey(c, due)));
  // The next due date inside the bill's start and end dates; null once it has ended.
  const next = nextScheduledDue(c, addDays(today, 1));
  const untilNext = next === null ? 0 : daysUntil(next, today);
  if (!c.active) return { state: 'paused', dueDate: next ?? c.endsOn ?? today, days: untilNext };

  const monthly = (c.frequency ?? 'monthly') === 'monthly';
  const prev = previousScheduledDue(c, today);
  const prevCounts = prev !== null && c.startDate !== null && prev >= c.startDate;
  // Frequent schedules offer the oldest outstanding occurrence in the catch-up window.
  const unpaid = monthly
    ? prevCounts && !paid.has(billCycleKey(c, prev)) ? prev : undefined
    : missedDueDates({ ...c, lastAutoDue: null }, today).find((due) => !paid.has(due));
  if (unpaid !== undefined) {
    return unpaid === today
      ? { state: 'due', dueDate: unpaid, days: 0 }
      : { state: 'overdue', dueDate: unpaid, days: daysUntil(today, unpaid) };
  }
  if (next === null) return { state: 'ended', dueDate: c.endsOn ?? today, days: 0 };
  if (paid.has(billCycleKey(c, next)) || (monthly && paid.has(monthKey(today)))) {
    return { state: 'paid', dueDate: next, days: untilNext };
  }
  return { state: 'upcoming', dueDate: next, days: untilNext };
}

/**
 * What a bill is expected to cost this month. A variable bill uses what was last paid, since that is
 * closer than the estimate typed in when it was added; a fixed bill is always its amount.
 */
export function billEstimate(c: Commitment, expenses: Expense[]): number {
  if (!c.variable) return c.amount;
  return lastPaidFor(c.id, expenses) ?? c.amount;
}

/** The latest amount paid for a bill (by due date), or null when it was never paid. */
export function lastPaidFor(commitmentId: number, expenses: Expense[]): number | null {
  let best: Expense | null = null;
  for (const e of expenses) {
    if (e.commitmentId !== commitmentId || e.dueDate === null) continue;
    if (!best || (e.dueDate as string) > (best.dueDate as string)) best = e;
  }
  return best ? best.amount : null;
}

/** The due dates of one bill that already have their spending. */
export function paidDueDatesFor(commitmentId: number, expenses: Expense[]): string[] {
  return expenses.filter((e) => e.commitmentId === commitmentId && e.dueDate !== null).map((e) => e.dueDate as string);
}

/**
 * Due dates auto-record still has to handle: after the last one it handled, not before the bill was
 * added, up to today. Oldest first, with up to one year's worth of occurrences.
 */
export function missedDueDates(c: Commitment, today: string): string[] {
  const out: string[] = [];
  if (c.startDate === null) return out;
  let cursor = previousScheduledDue(c, today);
  const limit = Math.ceil(occurrencesPerYear(c));
  for (let i = 0; i < limit && cursor !== null; i++) {
    if (cursor < c.startDate || (c.startsOn !== null && cursor < c.startsOn)) break;
    if (c.lastAutoDue !== null && cursor <= c.lastAutoDue) break;
    out.unshift(cursor);
    cursor = shiftDue(c, cursor, -1);
  }
  return out;
}

/**
 * Adjusts a bill that is being edited so the edit cannot invent payments:
 * - resuming a paused bill, or changing its day of month, starts its schedule today (months paused, or
 *   already paid under the old day, are not due again);
 * - switching automatic recording on starts from the latest due date, so earlier months that were
 *   entered by hand are not recorded a second time.
 * New bills (`old` is null) and ordinary edits are returned unchanged.
 */
export function applyBillChange(old: Commitment | null, next: Commitment, today: string): Commitment {
  if (!old) return next;
  const resumed = !old.active && next.active;
  const scheduleChanged = old.dayOfMonth !== next.dayOfMonth || (old.frequency ?? 'monthly') !== (next.frequency ?? 'monthly') || (old.dueMonth ?? null) !== (next.dueMonth ?? null);
  if (resumed || scheduleChanged) return { ...next, startDate: today, lastAutoDue: null };
  if (!old.autoRecord && next.autoRecord) return { ...next, lastAutoDue: previousScheduledDue(next, today) };
  return next;
}

/**
 * What the bill list offers for a bill's next payment:
 * - `now`: due today, overdue, or due later in the current budget period: Mark paid.
 * - `wait`: not started or issued yet, or due in a later budget period.
 * - `none`: nothing to pay (paused, ended or already paid).
 */
export type PayMode = 'now' | 'wait' | 'none';

export function payMode(i: { commitment: Commitment; status: BillStatus; today: string; startDay: number }): PayMode {
  const { commitment: c, status, today, startDay } = i;
  if (status.state === 'due' || status.state === 'overdue') return 'now';
  if (status.state !== 'upcoming') return 'none';
  if ((c.startsOn !== null && c.startsOn > today) || !isBillReleased(c, status.dueDate, today)) return 'wait';
  return periodKey(status.dueDate, startDay) <= periodKey(today, startDay) ? 'now' : 'wait';
}

/** A payment is never dated in the future: later dates (and malformed ones) become today. */
export function clampPaymentDate(date: string, today: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today ? date : today;
}
