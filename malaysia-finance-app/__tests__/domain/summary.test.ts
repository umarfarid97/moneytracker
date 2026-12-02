import { budgetAlert, buildHome, groupByDay, monthSpent } from '@/domain/summary';
import type { Budget, Category, Expense } from '@/domain/types';

const cat = (id: number, name: string): Category => ({ id, name, icon: 'x', sortOrder: id });
const categories = [cat(1, 'Makan'), cat(2, 'Transport'), cat(3, 'Hiburan')];
const exp = (id: number, categoryId: number, amount: number, date: string): Expense => ({
  id, amount, categoryId, date, note: '', receiptUri: null,
  paymentMethodId: null, reliefId: null, reliefAmount: null, commitmentId: null, dueDate: null,
});
const budget = (categoryId: number, limit: number, month = '2026-10'): Budget => ({ categoryId, month, limit });

describe('buildHome', () => {
  const today = '2026-10-24';
  const expenses = [
    exp(1, 1, 8640, today), // Makan today
    exp(2, 1, 33360, '2026-10-10'), // Makan earlier this month -> Makan month 42000
    exp(3, 2, 31000, '2026-10-12'),
    exp(4, 3, 26000, '2026-10-05'),
    exp(5, 1, 99999, '2026-09-30'), // last month: ignored
  ];
  const budgets = [budget(1, 60000), budget(2, 35000), budget(3, 20000), budget(1, 1, '2026-09')];

  test('one tile per budgeted category with left amount and status', () => {
    const home = buildHome({ categories, expenses, budgets, today });
    expect(home.tiles.map((t) => (t.limit === null ? null : [t.name, t.spent, t.left, t.status]))).toEqual([
      ['Makan', 42000, 18000, 'on-track'],
      ['Transport', 31000, 4000, 'tight'],
      ['Hiburan', 26000, -6000, 'over'],
    ]);
  });

  test('today total includes every category', () => {
    const home = buildHome({ categories, expenses: [...expenses, exp(6, 3, 500, today)], budgets, today });
    expect(home.todaySpent).toBe(8640 + 500);
  });

  test('categories without a budget this month still get a tile, with what was spent', () => {
    const home = buildHome({ categories, expenses, budgets: [budget(1, 60000)], today });
    expect(home.tiles.map((t) => [t.name, t.limit, t.spent])).toEqual([
      ['Makan', 60000, 42000],
      ['Transport', null, 31000],
      ['Hiburan', null, 26000],
    ]);
    expect(home.hasBudget).toBe(true);
    // only the budgeted category counts towards today's allowance
    expect(home.today).toEqual({ perDay: (60000 - 33360) / 8 - 0, left: (60000 - 33360) / 8 - 8640 });
  });

  test('no budgets at all means every tile says so and no daily allowance', () => {
    const home = buildHome({ categories, expenses, budgets: [], today });
    expect(home.hasBudget).toBe(false);
    expect(home.tiles.map((t) => t.limit)).toEqual([null, null, null]);
    expect(home.today).toBeNull();
  });

  test('left for today uses the whole budget and the days remaining', () => {
    const home = buildHome({ categories, expenses, budgets, today });
    // limit 115000, spent in budgeted categories 99000, of which 8640 today, 8 days left (24..31)
    // start of day left = 115000 - (99000 - 8640) = 24640 -> 3080 a day -> minus 8640 = -5560
    expect(home.today).toEqual({ perDay: 3080, left: 3080 - 8640 });
  });

  test('a budget on a deleted category is ignored', () => {
    const home = buildHome({ categories, expenses, budgets: [budget(99, 1000)], today });
    expect(home.tiles.map((t) => t.categoryId)).toEqual([1, 2, 3]);
    expect(home.hasBudget).toBe(false);
  });
});

describe('monthSpent', () => {
  test('sums only expenses in that month', () => {
    expect(monthSpent([exp(1, 1, 100, '2026-10-31'), exp(2, 1, 200, '2026-11-01')], '2026-10')).toBe(100);
  });
});

describe('groupByDay', () => {
  test('groups newest day first with a day total', () => {
    const groups = groupByDay([exp(1, 1, 100, '2026-10-24'), exp(2, 1, 250, '2026-10-24'), exp(3, 1, 400, '2026-10-20')]);
    expect(groups.map((g) => [g.date, g.total, g.items.length])).toEqual([
      ['2026-10-24', 350, 2],
      ['2026-10-20', 400, 1],
    ]);
  });
  test('empty list gives no groups', () => {
    expect(groupByDay([])).toEqual([]);
  });
});

describe('budgetAlert', () => {
  const budgets = [budget(1, 10000)];
  const base = { budgets, categoryId: 1, date: '2026-10-24' };

  test('fires when spending moves a category from on-track to tight', () => {
    const a = budgetAlert({ ...base, expenses: [exp(1, 1, 5000, '2026-10-02')], amount: 3000 });
    expect(a).toEqual({ status: 'tight', spent: 8000, limit: 10000 });
  });

  test('fires when it goes over, including straight from on-track', () => {
    expect(budgetAlert({ ...base, expenses: [exp(1, 1, 9000, '2026-10-02')], amount: 2000 })).toEqual({ status: 'over', spent: 11000, limit: 10000 });
    expect(budgetAlert({ ...base, expenses: [], amount: 12000 })).toEqual({ status: 'over', spent: 12000, limit: 10000 });
  });

  test('does not repeat while the status stays the same', () => {
    expect(budgetAlert({ ...base, expenses: [exp(1, 1, 8500, '2026-10-02')], amount: 500 })).toBeNull();
    expect(budgetAlert({ ...base, expenses: [exp(1, 1, 11000, '2026-10-02')], amount: 500 })).toBeNull();
  });

  test('stays quiet while still on track, or when the category has no budget this month', () => {
    expect(budgetAlert({ ...base, expenses: [], amount: 1000 })).toBeNull();
    expect(budgetAlert({ ...base, categoryId: 2, expenses: [], amount: 99999 })).toBeNull();
    expect(budgetAlert({ ...base, date: '2026-11-02', expenses: [], amount: 99999 })).toEqual({
      limit: 10000, spent: 99999, status: 'over',
    });
  });

  test('only counts spending in the same category and month', () => {
    const list = [exp(1, 2, 9000, '2026-10-02'), exp(2, 1, 9000, '2026-09-30')];
    expect(budgetAlert({ ...base, expenses: list, amount: 3000 })).toBeNull();
  });
});
