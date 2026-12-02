import type { Sen } from './money';

export type Category = { id: number; name: string; icon: string; sortOrder: number };

export type PaymentKind = 'cash' | 'debit' | 'credit' | 'ewallet' | 'transfer';
export type PaymentMethod = { id: number; name: string; kind: PaymentKind; sortOrder: number };

export type Expense = {
  id: number;
  amount: Sen;
  categoryId: number;
  date: string;
  note: string;
  receiptUri: string | null;
  paymentMethodId: number | null;
  /** Tax relief this spending counts toward (see data/tax), or null. */
  reliefId: string | null;
  /** Part of `amount` that qualifies for the relief; null means all of it. */
  reliefAmount: Sen | null;
  /** SST (service tax) included in `amount`, as read from the receipt; null when unknown. */
  sst?: Sen | null;
  /** The bill this spending paid, with the due date it paid (both null for ordinary spending). */
  commitmentId: number | null;
  dueDate: string | null;
  /** Spent abroad: the currency code (null or 'MYR' for ringgit), the amount in that currency's smallest unit, and the ringgit per unit used. `amount` is always the ringgit value. */
  currency?: string | null;
  foreignAmount?: Sen | null;
  fxRate?: number | null;
};

type ExpenseExtras = 'paymentMethodId' | 'reliefId' | 'reliefAmount' | 'commitmentId' | 'dueDate';
/** What callers pass when adding spending: the extras may be left out and become null. */
export type NewExpense = Omit<Expense, 'id' | ExpenseExtras> & Partial<Pick<Expense, ExpenseExtras>>;

export function withExpenseDefaults(input: NewExpense): Omit<Expense, 'id'> {
  return {
    paymentMethodId: null,
    reliefId: null,
    reliefAmount: null,
    sst: null,
    commitmentId: null,
    dueDate: null,
    ...input,
  };
}

export type Budget = { categoryId: number; month: string; limit: Sen };
export type BudgetChange = Omit<Budget, 'limit'> & { limit: Sen | null };
export type CommitmentFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type CommitmentKind = 'bill' | 'loan' | 'subscription';
export type LoanType = 'home' | 'car' | 'ptptn' | 'personal' | 'bnpl' | 'installment';

export type Commitment = {
  id: number;
  name: string;
  amount: Sen;
  /** Day of the month, or ISO weekday (1–7) for weekly commitments. */
  dayOfMonth: number;
  /** Older data defaults to a monthly schedule. */
  frequency?: CommitmentFrequency;
  dueMonth?: number | null;
  billLeadDays?: number | null;
  icon?: string | null;
  /** Monthly statement day, independent of the payment due day. */
  billDayOfMonth: number | null;
  kind: CommitmentKind;
  active: boolean;
  /** Defaults applied to the spending this bill records. */
  categoryId: number | null;
  paymentMethodId: number | null;
  reliefId: string | null;
  /** Record the spending automatically on the due date. */
  autoRecord: boolean;
  /** Day the bill was added: earlier due dates are never shown as overdue. */
  startDate: string | null;
  /** Latest due date auto-record has handled, so a deleted spending is not recreated. */
  lastAutoDue: string | null;
  /** The amount changes every month (e.g. electricity): `amount` is only an estimate. */
  variable: boolean;
  /** Loans only (see domain/loanTracker): what kind of loan, null for bills and untracked loans. */
  loanType: LoanType | null;
  /** What was still owed on `loanBalanceDate`; payments recorded from that day on bring it down. */
  loanBalance: Sen | null;
  loanBalanceDate: string | null;
  /** The amount first borrowed, for the progress bar. */
  loanOriginal: Sen | null;
  /** Yearly interest in percent; null means none is charged on the balance. */
  loanRatePct: number | null;
  /** Loans only: date of the first instalment (YYYY-MM-DD), which tells what number the current instalment is; null when not entered. */
  loanStart: string | null;
  /** First day the bill counts (YYYY-MM-DD); null means it has always applied. */
  startsOn: string | null;
  /** Last day the bill counts, e.g. when a subscription or plan ends; null means it never ends. */
  endsOn: string | null;
};

type CommitmentExtras =
  | 'billDayOfMonth' | 'categoryId' | 'paymentMethodId' | 'reliefId' | 'autoRecord' | 'startDate' | 'lastAutoDue' | 'variable'
  | 'loanType' | 'loanBalance' | 'loanBalanceDate' | 'loanOriginal' | 'loanRatePct' | 'loanStart' | 'startsOn' | 'endsOn';
export type NewCommitment = Omit<Commitment, 'id' | CommitmentExtras> & Partial<Pick<Commitment, CommitmentExtras>>;

export function withCommitmentDefaults(input: NewCommitment): Omit<Commitment, 'id'> {
  return {
    billDayOfMonth: null,
    frequency: 'monthly',
    dueMonth: null,
    billLeadDays: null,
    categoryId: null,
    paymentMethodId: null,
    reliefId: null,
    autoRecord: false,
    startDate: null,
    lastAutoDue: null,
    variable: false,
    loanType: null,
    loanBalance: null,
    loanBalanceDate: null,
    loanOriginal: null,
    loanRatePct: null,
    loanStart: null,
    startsOn: null,
    endsOn: null,
    ...input,
  };
}

export type ReliefClaim = {
  id: number;
  reliefId: string;
  year: number;
  amount: Sen;
  receiptUri: string | null;
  note: string;
};
export type Profile = {
  grossMonthly: Sen;
  netMonthlyOverride: Sen | null;
  epfRate: number;
  socsoMonthly: Sen;
  eisMonthly: Sen;
  /** Day of the month the budget period starts (1-31; a short month uses its last day). 1 is the calendar month. */
  budgetStartDay: number;
  /** Day of the month the Spending page's month starts (1-31), its own setting apart from the salary day. 1 is the calendar month. */
  spendingStartDay: number;
  /** Days before a bill or loan is due that its reminder fires (0-7); 0 is the morning of the due date. */
  reminderDays: number;
  /** Monthly income tax (PCB) from the payslip; 0 when not entered, then it is estimated from the tax calculation. */
  pcbMonthly: Sen;
};
