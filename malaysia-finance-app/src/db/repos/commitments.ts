import { withCommitmentDefaults, type Commitment, type NewCommitment } from '@/domain/types';
import type { Db } from '../types';

type Row = Omit<Commitment, 'active' | 'autoRecord' | 'variable'> & { active: number; autoRecord: number; variable: number };

const SELECT = `SELECT id, name, amount, day_of_month AS dayOfMonth, kind, active,
  category_id AS categoryId, payment_method_id AS paymentMethodId, relief_id AS reliefId,
  auto_record AS autoRecord, start_date AS startDate, last_auto_due AS lastAutoDue, variable,
  loan_type AS loanType, loan_balance AS loanBalance, loan_balance_date AS loanBalanceDate,
  loan_original AS loanOriginal, loan_rate_pct AS loanRatePct, loan_start AS loanStart, starts_on AS startsOn, ends_on AS endsOn, bill_day_of_month AS billDayOfMonth, frequency, due_month AS dueMonth, bill_lead_days AS billLeadDays, icon FROM commitments`;

const toCommitment = (r: Row): Commitment => ({
  ...r, active: r.active === 1, autoRecord: r.autoRecord === 1, variable: r.variable === 1,
});

const values = (c: Omit<Commitment, 'id'>) => [
  c.name, c.amount, c.dayOfMonth, c.kind, c.active ? 1 : 0, c.categoryId, c.paymentMethodId, c.reliefId,
  c.autoRecord ? 1 : 0, c.startDate, c.lastAutoDue, c.variable ? 1 : 0,
  c.loanType, c.loanBalance, c.loanBalanceDate, c.loanOriginal, c.loanRatePct, c.loanStart, c.startsOn, c.endsOn, c.billDayOfMonth, c.frequency ?? 'monthly', c.dueMonth ?? null, c.billLeadDays ?? null, c.icon ?? null,
];

export async function listCommitments(db: Db): Promise<Commitment[]> {
  const rows = await db.all<Row>(`${SELECT} ORDER BY day_of_month, id`);
  return rows.map(toCommitment);
}

export async function addCommitment(db: Db, input: NewCommitment): Promise<Commitment> {
  const full = withCommitmentDefaults(input);
  const r = await db.run(
    `INSERT INTO commitments (name, amount, day_of_month, kind, active, category_id, payment_method_id,
       relief_id, auto_record, start_date, last_auto_due, variable, loan_type, loan_balance, loan_balance_date,
       loan_original, loan_rate_pct, loan_start, starts_on, ends_on, bill_day_of_month, frequency, due_month, bill_lead_days, icon) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    values(full),
  );
  return { id: r.lastInsertRowId, ...full };
}

export async function updateCommitment(db: Db, c: Commitment): Promise<void> {
  await db.run(
    `UPDATE commitments SET name = ?, amount = ?, day_of_month = ?, kind = ?, active = ?, category_id = ?,
       payment_method_id = ?, relief_id = ?, auto_record = ?, start_date = ?, last_auto_due = ?, variable = ?,
       loan_type = ?, loan_balance = ?, loan_balance_date = ?, loan_original = ?, loan_rate_pct = ?, loan_start = ?, starts_on = ?, ends_on = ?, bill_day_of_month = ?, frequency = ?, due_month = ?, bill_lead_days = ?, icon = ? WHERE id = ?`,
    [...values(c), c.id],
  );
}

export async function deleteCommitment(db: Db, id: number, withPayments = false): Promise<void> {
  if (withPayments) {
    await db.transaction(async () => {
      await db.run('DELETE FROM expenses WHERE commitment_id = ?', [id]);
      await db.run('DELETE FROM commitments WHERE id = ?', [id]);
    });
    return;
  }
  await db.run('DELETE FROM commitments WHERE id = ?', [id]);
}
