import type { Db, SqlParam } from '../types';
import { deleteSetting, getSetting } from './appSettings';

const profileKey = 'demo.profile';
const profileFields = ['gross_monthly', 'socso_monthly', 'eis_monthly', 'pcb_monthly', 'budget_start_day'] as const;
const taggedTables = [
  'expenses', 'owed_entries', 'income_entries', 'commitments', 'owed_projects',
  'income_rules', 'relief_claims', 'retirement_entries', 'giving_records', 'savings_accounts',
] as const;

/** Retire the sample records left by older app versions while keeping user-entered rows. */
export async function retireDemoData(db: Db): Promise<void> {
  const tagged = await db.get('SELECT 1 FROM demo_records LIMIT 1');
  const savedProfile = await getSetting(db, profileKey);
  if (!tagged && !savedProfile) return;

  await db.transaction(async () => {
    if (tagged) {
      await db.run(`UPDATE expenses SET commitment_id = NULL, due_date = NULL
        WHERE commitment_id IN (SELECT c.id FROM commitments c JOIN demo_records d ON d.ref = c.uid WHERE d.tbl = 'commitments')
          AND uid NOT IN (SELECT ref FROM demo_records WHERE tbl = 'expenses')`);
      await db.run(`UPDATE owed_entries SET project_id = NULL
        WHERE project_id IN (SELECT p.id FROM owed_projects p JOIN demo_records d ON d.ref = p.uid WHERE d.tbl = 'owed_projects')
          AND uid NOT IN (SELECT ref FROM demo_records WHERE tbl = 'owed_entries')`);
      await db.run("INSERT OR REPLACE INTO sync_state (key, value) VALUES ('applying', '1')");
      await db.run(`DELETE FROM income_entries WHERE EXISTS (
        SELECT 1 FROM demo_records WHERE tbl = 'income_rules' AND instr(income_entries.uid, 'inc-' || ref || '-') = 1
      )`);
      await db.run(`DELETE FROM budgets WHERE EXISTS (
        SELECT 1 FROM demo_records d JOIN categories c ON c.id = budgets.category_id
        WHERE d.tbl = 'budgets' AND d.ref = c.uid || '|' || budgets.month
      )`);
      for (const table of taggedTables) {
        await db.run(`DELETE FROM ${table} WHERE uid IN (SELECT ref FROM demo_records WHERE tbl = ?)`, [table]);
      }
      await db.run('DELETE FROM demo_records');
      await db.run("DELETE FROM sync_state WHERE key = 'applying'");
    }
    if (savedProfile) {
      let saved: { prev?: Record<string, SqlParam>; demo?: Record<string, SqlParam> } | null = null;
      try {
        saved = JSON.parse(savedProfile);
      } catch {
        // A malformed legacy setting cannot restore profile fields.
      }
      for (const field of profileFields) {
        const previous = saved?.prev?.[field];
        const sample = saved?.demo?.[field];
        if (typeof previous === 'number' && typeof sample === 'number') {
          await db.run(`UPDATE profile SET ${field} = ? WHERE id = 1 AND ${field} = ?`, [previous, sample]);
        }
      }
      await deleteSetting(db, profileKey);
    }
  });
}
