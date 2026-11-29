import { addDays, daysInMonth, todayKL } from './dates';
import type { Sen } from './money';
import type { Commitment, CommitmentFrequency } from './types';

const pad = (n: number) => n.toString().padStart(2, '0');

/** Next date (today included) a monthly commitment falls due; short months use their last day. */
export function nextDueDate(dayOfMonth: number, today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const thisMonthDay = Math.min(dayOfMonth, daysInMonth(y, m));
  if (thisMonthDay >= d) return `${y}-${pad(m)}-${pad(thisMonthDay)}`;
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(dayOfMonth, daysInMonth(ny, nm)))}`;
}

const dayNumber = (date: string): number => {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

export function daysUntil(due: string, today: string): number {
  return dayNumber(due) - dayNumber(today);
}

export type Recurrence = Pick<Commitment, 'frequency' | 'dayOfMonth' | 'dueMonth'>;
type WindowedRecurrence = Recurrence & Pick<Commitment, 'startsOn' | 'endsOn'>;

export const FREQUENCIES = ['monthly', 'weekly', 'yearly', 'daily'] as const;
const OCCURRENCES_PER_YEAR: Record<CommitmentFrequency, number> = { daily: 365.25, weekly: 365.25 / 7, monthly: 12, yearly: 1 };
export const occurrencesPerYear = (c: Pick<Commitment, 'frequency'>) => OCCURRENCES_PER_YEAR[c.frequency ?? 'monthly'];
export const monthlyEquivalent = (c: Pick<Commitment, 'frequency'>, amount: Sen) => Math.round(amount * occurrencesPerYear(c) / 12);

function dayInMonth(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(Math.min(day, daysInMonth(year, month)))}`;
}

export function isoWeekday(date: string): number {
  return ((dayNumber(date) + 3) % 7 + 7) % 7 + 1;
}

/** Shifts a due date by whole payment cycles, preserving the configured day in short months. */
export function shiftDue(c: Recurrence, due: string, count: number): string {
  if (c.frequency === 'daily') return addDays(due, count);
  if (c.frequency === 'weekly') return addDays(due, count * 7);
  const [year, month] = due.split('-').map(Number);
  if (c.frequency === 'yearly') return dayInMonth(year + count, c.dueMonth ?? month, c.dayOfMonth);
  const index = year * 12 + month - 1 + count;
  return dayInMonth(Math.floor(index / 12), index % 12 + 1, c.dayOfMonth);
}

export function nextOccurrence(c: Recurrence, from: string): string {
  if (c.frequency === 'daily') return from;
  if (c.frequency === 'weekly') return addDays(from, (c.dayOfMonth - isoWeekday(from) + 7) % 7);
  if (c.frequency === 'yearly') {
    const year = Number(from.slice(0, 4));
    const due = dayInMonth(year, c.dueMonth ?? 1, c.dayOfMonth);
    return due < from ? shiftDue(c, due, 1) : due;
  }
  return nextDueDate(c.dayOfMonth, from);
}

export function previousScheduledDue(c: WindowedRecurrence, to: string): string | null {
  const end = c.endsOn !== null && c.endsOn < to ? c.endsOn : to;
  const forward = nextOccurrence(c, end);
  const due = forward === end ? forward : shiftDue(c, forward, -1);
  return c.startsOn !== null && due < c.startsOn ? null : due;
}

/** Whether `date` falls inside the bill's optional start and end dates. */
export function isWithinWindow(c: Pick<Commitment, 'startsOn' | 'endsOn'>, date: string): boolean {
  return (c.startsOn === null || date >= c.startsOn) && (c.endsOn === null || date <= c.endsOn);
}

/** The first due date on or after `from` that the bill really applies to, or null once its end date has passed. */
export function nextScheduledDue(c: WindowedRecurrence, from: string): string | null {
  const start = c.startsOn !== null && c.startsOn > from ? c.startsOn : from;
  const due = nextOccurrence(c, start);
  return c.endsOn !== null && due > c.endsOn ? null : due;
}

/** Every due date from `from` to `to` (both included) that falls inside the bill's start and end dates. */
export function dueDatesBetween(c: WindowedRecurrence, from: string, to: string): string[] {
  const out: string[] = [];
  for (let due = nextScheduledDue(c, from); due !== null && due <= to; due = nextScheduledDue(c, addDays(due, 1))) out.push(due);
  return out;
}

/** True once the bill's end date is behind us: it will never fall due again. */
export function hasEnded(c: Pick<Commitment, 'endsOn'>, today: string): boolean {
  return c.endsOn !== null && c.endsOn < today;
}

export function monthlyCommitmentTotal(list: Commitment[]): Sen {
  return list.reduce((sum, c) => (c.active ? sum + monthlyEquivalent(c, c.amount) : sum), 0);
}

/**
 * The next reminder that is still in the future: 09:00 Kuala Lumpur time (01:00 UTC) `leadDays` days before a
 * due date (the day before by default, 0 for the morning of the due date). If this month's reminder has
 * already passed, it moves on to the following month.
 */
export function nextReminder(dayOfMonth: number, now: Date, leadDays = 1): { dueDate: string; fireAt: Date } {
  let dueDate = nextDueDate(dayOfMonth, todayKL(now));
  for (let i = 0; i < 24; i++) {
    const fireAt = new Date(`${addDays(dueDate, -leadDays)}T01:00:00Z`);
    if (fireAt.getTime() > now.getTime()) return { dueDate, fireAt };
    dueDate = nextDueDate(dayOfMonth, addDays(dueDate, 1));
  }
  throw new Error('no upcoming reminder found');
}

/** Like nextReminder, but only for due dates inside the bill's start and end dates; null when none is left. */
export function nextReminderFor(
  c: WindowedRecurrence, now: Date, leadDays = 1,
): { dueDate: string; fireAt: Date } | null {
  let dueDate = nextScheduledDue(c, todayKL(now));
  for (let i = 0; i < 24 && dueDate !== null; i++) {
    const fireAt = new Date(`${addDays(dueDate, -leadDays)}T01:00:00Z`);
    if (fireAt.getTime() > now.getTime()) return { dueDate, fireAt };
    dueDate = nextScheduledDue(c, addDays(dueDate, 1));
  }
  return null;
}
