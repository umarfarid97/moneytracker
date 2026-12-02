import { useMemo } from 'react';
import { budgetsForPeriod } from '@/domain/budget';
import { shiftMonth } from '@/domain/dates';
import { useData } from './DataProvider';

/** Budgets for one month (`YYYY-MM`). */
export function useBudgets(month: string) {
  const { budgets, getBudgets, setBudget, removeBudget } = useData();
  const data = useMemo(() => budgetsForPeriod(budgets, month), [budgets, month]);

  /** Copies last month's limits into this month, keeping any limit already set here. */
  async function copyFromLast(): Promise<void> {
    const latest = getBudgets();
    const last = budgetsForPeriod(latest, shiftMonth(month, -1));
    const have = new Set(latest.filter((b) => b.month === month).map((b) => b.categoryId));
    for (const b of last) {
      if (!have.has(b.categoryId)) await setBudget({ ...b, month });
    }
  }

  /** Clears the category's limit from this cycle forward. */
  const remove = (categoryId: number) => removeBudget(categoryId, month);

  return { data, set: setBudget, remove, copyFromLast };
}
