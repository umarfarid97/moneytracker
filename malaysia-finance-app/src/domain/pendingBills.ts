import { billCycleKey, paidDueDatesFor } from './bills';
import { dueDatesBetween } from './commitments';
import { isPaidOff } from './loanTracker';
import type { Commitment, Expense } from './types';

export type PendingBill = { commitment: Commitment; dueDate: string; overdue: boolean };

/**
 * Unpaid recurring occurrences due in the displayed Spending range.
 * The tracking start prevents projecting missed payments from before the schedule was recorded.
 */
export function pendingBills(i: { commitments: Commitment[]; expenses: Expense[]; today: string; from: string; through: string }): PendingBill[] {
  const out: PendingBill[] = [];
  for (const c of i.commitments) {
    if (c.id <= 0 || !c.active || isPaidOff(c, i.expenses)) continue;
    const trackingStart = c.startDate ?? c.startsOn ?? i.today;
    const from = trackingStart > i.from ? trackingStart : i.from;
    const paid = new Set(paidDueDatesFor(c.id, i.expenses).map((due) => billCycleKey(c, due)));
    for (const dueDate of dueDatesBetween(c, from, i.through)) {
      if (!paid.has(billCycleKey(c, dueDate))) out.push({ commitment: c, dueDate, overdue: dueDate < i.today });
    }
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.commitment.name.localeCompare(b.commitment.name));
}
