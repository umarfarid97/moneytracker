import { HOME_LAYOUT_AT_KEY, HOME_LAYOUT_KEY, parseHomeLayout } from '@/domain/homeLayout';
import { DEFAULT_PROJECT_UID } from '../migrations';
import type { Db } from '../types';
import { setSetting } from './appSettings';
import { forgetDemoData } from './demo';
import { saveProfile } from './profile';

const RECORD_TABLES = [
  'expenses', 'budgets', 'commitments', 'relief_claims', 'retirement_entries', 'giving_records',
  'savings_accounts', 'owed_entries', 'owed_projects', 'income_entries', 'income_rules',
  'categories', 'payment_methods',
] as const;

/** Reset finance records and their defaults. Normal deletion triggers record removals for sync. */
export async function clearFinanceData(db: Db): Promise<void> {
  const now = Date.now();
  await db.transaction(async () => {
    for (const table of RECORD_TABLES) await db.run(`DELETE FROM ${table}`);
    await db.run(
      `INSERT INTO categories (id, name, icon, sort_order, uid, updated_at) VALUES
        (1, 'Makan', 'utensils', 1, 'cat-Makan', ?),
        (2, 'Transport', 'car', 2, 'cat-Transport', ?),
        (3, 'Bil', 'receipt', 3, 'cat-Bil', ?),
        (4, 'Rumah', 'home', 4, 'cat-Rumah', ?),
        (5, 'Hiburan', 'film', 5, 'cat-Hiburan', ?),
        (6, 'Kesihatan', 'heart', 6, 'cat-Kesihatan', ?),
        (7, 'Pendidikan', 'book', 7, 'cat-Pendidikan', ?),
        (8, 'Lain-lain', 'dots', 8, 'cat-Lain-lain', ?),
        (9, 'Loan', 'cash-outline', 9, 'cat-Loan', ?),
        (10, 'Subscription', 'repeat-outline', 10, 'cat-Subscription', ?)`,
      Array(10).fill(now),
    );
    await db.run(
      `INSERT INTO payment_methods (id, name, kind, sort_order, uid, updated_at) VALUES
        (1, 'Cash', 'cash', 1, 'pm-Cash', ?),
        (2, 'Debit card', 'debit', 2, 'pm-Debit card', ?),
        (3, 'Credit card', 'credit', 3, 'pm-Credit card', ?),
        (4, 'E-wallet', 'ewallet', 4, 'pm-E-wallet', ?),
        (5, 'Online transfer', 'transfer', 5, 'pm-Online transfer', ?)`,
      Array(5).fill(now),
    );
    await db.run("INSERT INTO owed_projects (name, uid, updated_at) VALUES ('General', ?, ?)", [DEFAULT_PROJECT_UID, now]);
    // Restored defaults represent edits to the same synced records.
    await db.run(`DELETE FROM sync_deleted WHERE
      (tbl = 'categories' AND uid IN (SELECT uid FROM categories)) OR
      (tbl = 'payment_methods' AND uid IN (SELECT uid FROM payment_methods)) OR
      (tbl = 'owed_projects' AND uid = ?)`, [DEFAULT_PROJECT_UID]);
    await saveProfile(db, {
      grossMonthly: 0, netMonthlyOverride: null, epfRate: 0.11, socsoMonthly: 0, eisMonthly: 0,
      budgetStartDay: 1, spendingStartDay: 1, reminderDays: 1, pcbMonthly: 0,
    });
    await forgetDemoData(db);
    await setSetting(db, HOME_LAYOUT_KEY, JSON.stringify(parseHomeLayout(null)));
    await setSetting(db, HOME_LAYOUT_AT_KEY, String(now));
  });
}
