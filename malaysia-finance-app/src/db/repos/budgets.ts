import type { Budget, BudgetChange } from '@/domain/types';
import type { Db } from '../types';

export function listBudgets(db: Db, month: string): Promise<Budget[]> {
  return db.all<Budget>(
    'SELECT category_id AS categoryId, month, limit_sen AS "limit" FROM budgets WHERE month = ? ORDER BY category_id',
    [month],
  );
}

export async function setBudget(db: Db, b: Budget): Promise<void> {
  await db.run(
    `INSERT INTO budgets (category_id, month, limit_sen, updated_at)
     VALUES (?, ?, ?, MAX(?, COALESCE((
       SELECT d.deleted_at + 1 FROM sync_deleted d JOIN categories c ON d.uid = c.uid || '|' || ?
       WHERE d.tbl = 'budgets' AND c.id = ?
     ), 0)))
     ON CONFLICT(category_id, month) DO UPDATE SET
       limit_sen = excluded.limit_sen, updated_at = MAX(excluded.updated_at, budgets.updated_at + 1)`,
    [b.categoryId, b.month, b.limit, Date.now(), b.month, b.categoryId],
  );
}

export function listAllBudgets(db: Db): Promise<Budget[]> {
  return db.all<Budget>(
    'SELECT category_id AS categoryId, month, limit_sen AS "limit" FROM budgets ORDER BY month, category_id',
  );
}

/** A synced budget deletion also marks the cycle where a limit stops carrying forward. */
export function listBudgetChanges(db: Db): Promise<BudgetChange[]> {
  return db.all<BudgetChange>(`
    SELECT category_id AS categoryId, month, limit_sen AS "limit" FROM budgets
    UNION ALL
    SELECT c.id, substr(d.uid, -7), NULL
    FROM sync_deleted d JOIN categories c ON d.uid = c.uid || '|' || substr(d.uid, -7)
    WHERE d.tbl = 'budgets' AND substr(d.uid, -7) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'
      AND NOT EXISTS (SELECT 1 FROM budgets b WHERE b.category_id = c.id AND b.month = substr(d.uid, -7))
    ORDER BY month, categoryId
  `);
}

export async function deleteBudget(db: Db, categoryId: number, month: string): Promise<void> {
  await db.transaction(async () => {
    const prior = await db.get<{ updated_at: number }>(
      'SELECT updated_at FROM budgets WHERE category_id = ? AND month = ?', [categoryId, month],
    );
    await db.run('DELETE FROM budgets WHERE category_id = ? AND month = ?', [categoryId, month]);
    // Inherited limits have no local budget row for the delete trigger to see.
    await db.run(`
      INSERT OR REPLACE INTO sync_deleted (tbl, uid, deleted_at)
      SELECT 'budgets', uid || '|' || ?, ? FROM categories WHERE id = ?
    `, [month, Math.max(Date.now(), (prior?.updated_at ?? 0) + 1), categoryId]);
  });
}
