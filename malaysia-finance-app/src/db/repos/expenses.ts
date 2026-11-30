import { withExpenseDefaults, type Expense, type NewExpense } from '@/domain/types';
import type { Db } from '../types';

const SELECT = `SELECT id, amount, category_id AS categoryId, date, note, receipt_uri AS receiptUri,
  payment_method_id AS paymentMethodId, relief_id AS reliefId, relief_amount AS reliefAmount, sst,
  commitment_id AS commitmentId, due_date AS dueDate, currency, foreign_amount AS foreignAmount,
  fx_rate AS fxRate FROM expenses`;

const COLUMNS =
  'amount, category_id, date, note, receipt_uri, payment_method_id, relief_id, relief_amount, sst, commitment_id, due_date, currency, foreign_amount, fx_rate';

const PLACEHOLDERS = COLUMNS.split(', ').map(() => '?').join(', ');

const values = (e: Omit<Expense, 'id'>) => [
  e.amount, e.categoryId, e.date, e.note, e.receiptUri, e.paymentMethodId, e.reliefId, e.reliefAmount, e.sst ?? null,
  e.commitmentId, e.dueDate, e.currency ?? 'MYR', e.foreignAmount ?? null, e.fxRate ?? null,
];

export async function addExpense(db: Db, input: NewExpense): Promise<Expense> {
  const full = withExpenseDefaults(input);
  const r = await db.run(`INSERT INTO expenses (${COLUMNS}) VALUES (${PLACEHOLDERS})`, values(full));
  return { id: r.lastInsertRowId, ...full };
}

/**
 * Records one payment per scheduled cycle. Monthly bills keep their cycle when the due day changes.
 */
export async function addBillExpense(db: Db, input: NewExpense): Promise<Expense | null> {
  const full = withExpenseDefaults(input);
  const r = await db.run(
    `INSERT OR IGNORE INTO expenses (${COLUMNS})
     SELECT ${PLACEHOLDERS}
     WHERE NOT EXISTS (
       SELECT 1 FROM expenses e JOIN commitments c ON c.id = e.commitment_id
       WHERE c.id = ? AND c.frequency = 'monthly' AND substr(e.due_date, 1, 7) = substr(?, 1, 7)
     )`,
    [...values(full), full.commitmentId, full.dueDate],
  );
  return r.changes === 0 ? null : { id: r.lastInsertRowId, ...full };
}

export async function updateExpense(db: Db, e: Expense): Promise<void> {
  await db.run(
    `UPDATE expenses SET amount = ?, category_id = ?, date = ?, note = ?, receipt_uri = ?,
       payment_method_id = ?, relief_id = ?, relief_amount = ?, sst = ?, commitment_id = ?, due_date = ?, currency = ?,
       foreign_amount = ?, fx_rate = ? WHERE id = ?`,
    [...values(e), e.id],
  );
}

export async function deleteExpense(db: Db, id: number): Promise<void> {
  await db.run('DELETE FROM expenses WHERE id = ?', [id]);
}

export function listExpensesByDate(db: Db, date: string): Promise<Expense[]> {
  return db.all<Expense>(`${SELECT} WHERE date = ? ORDER BY id DESC`, [date]);
}

/** month is `YYYY-MM`. */
export function listExpensesByMonth(db: Db, month: string): Promise<Expense[]> {
  return db.all<Expense>(`${SELECT} WHERE substr(date, 1, 7) = ? ORDER BY date DESC, id DESC`, [month]);
}

export function listAllExpenses(db: Db): Promise<Expense[]> {
  return db.all<Expense>(`${SELECT} ORDER BY date DESC, id DESC`);
}
