export const en = {
  appName: 'Mizan',
  tagline: 'Your private finances, only on this phone',
  ok: 'OK', cancel: 'Cancel', save: 'Save', delete: 'Delete', edit: 'Edit', add: 'Add', close: 'Close', next: 'Next', back: 'Back',
  confirm: 'Confirm', done: 'Done', yes: 'Yes', no: 'No', search: 'Search', all: 'All', none: 'None', optional: 'optional',
  continue: 'Continue', copy: 'Copy', copied: 'Copied', archive: 'Archive', unarchive: 'Unarchive', archived: 'Archived',

  // Security
  setupTitle: 'Secure Mizan',
  setupIntro: 'Mizan keeps everything on this phone, encrypted. Choose how you will unlock it. There is no account and no cloud.',
  usePin: 'PIN code', usePassword: 'Password',
  enterPin: 'Enter your PIN', enterPassword: 'Enter your password',
  createPin: 'Create a PIN (6–12 digits)', createPassword: 'Create a password (8+ characters, letters and digits)',
  confirmPin: 'Confirm PIN', confirmPassword: 'Confirm password', mismatch: 'They do not match',
  pin_format: 'PIN must be 6–12 digits', pin_too_simple: 'This PIN is too easy to guess',
  password_too_short: 'At least 8 characters', password_too_long: 'Too long', password_needs_letters_digits: 'Use letters and digits',
  recoveryTitle: 'Your recovery code',
  recoveryIntro: 'Write this code on paper and keep it somewhere safe. It is the ONLY way to get in if you forget your PIN/password. It is shown once.',
  recoveryConfirm: 'Type the last group to confirm you saved it',
  recoverySaved: 'I wrote it down',
  enableBioTitle: 'Unlock with fingerprint or face?',
  enableBioBody: 'Uses your phone\'s own biometric system. Mizan never sees or stores your fingerprint or face.',
  enableBio: 'Enable biometrics', skip: 'Not now',
  unlock: 'Unlock', unlockBio: 'Use fingerprint / face', bioPrompt: 'Unlock Mizan',
  wrongSecret: 'Incorrect. Attempts: {n}', lockedOut: 'Too many attempts. Try again in {s}s',
  bioInvalidated: 'Your phone\'s biometrics changed. Use your PIN/password, then re-enable biometrics in Settings.',
  forgot: 'Forgot PIN/password?', recoverTitle: 'Recover access', recoverIntro: 'Enter the recovery code you saved during setup.',
  recoveryCode: 'Recovery code', setNewSecret: 'Set a new PIN or password',
  sqlcipher_missing: 'This build lacks database encryption. It will not run unencrypted.',
  openError: 'Could not open the database.',

  // Tabs
  tabHome: 'Home', tabTransactions: 'Transactions', tabWallets: 'Wallets', tabReports: 'Reports', tabMore: 'More',

  // Dashboard
  netWorth: 'Net worth', assets: 'Assets', receivables: 'Owed to me', liabilities: 'I owe',
  thisMonth: 'This month', income: 'Income', expense: 'Expense', expenses: 'Expenses', net: 'Net', transfer: 'Transfer',
  todaySpending: 'Spent today', dailyLimit: 'Daily limit', remainingToday: 'Left today', safeToSpend: 'Safe to spend / day',
  daysLeft: '{n} days left', recent: 'Recent transactions', seeAll: 'See all', noTransactions: 'No transactions yet',
  missingRates: 'Not converted (no exchange rate): {c}', addRate: 'Add rate', upcoming: 'Upcoming',
  budgetsOverview: 'Budgets', quickAdd: 'Add',

  // Transactions
  newTransaction: 'New transaction', editTransaction: 'Edit transaction',
  type_income: 'Income', type_expense: 'Expense', type_transfer: 'Transfer', type_debt_in: 'Debt (in)', type_debt_out: 'Debt (out)', type_adjustment: 'Adjustment',
  amount: 'Amount', receivedAmount: 'Amount received ({c})', wallet: 'Wallet', fromWallet: 'From', toWallet: 'To', category: 'Category',
  date: 'Date', note: 'Note', uncategorized: 'Uncategorized', rateShown: 'Rate: 1 {a} = {r} {b}',
  deleteTxConfirm: 'Delete this transaction? Balances will be recalculated.',
  filterAll: 'All', noWallets: 'Create a wallet first',

  // Wallets
  newWallet: 'New wallet', editWallet: 'Edit wallet', name: 'Name', kind: 'Type', currency: 'Currency', openingBalance: 'Opening balance',
  kind_cash: 'Cash', kind_bank: 'Bank', kind_card: 'Card', kind_savings: 'Savings', kind_ewallet: 'E-wallet', kind_other: 'Other',
  includeInNetWorth: 'Include in net worth', balance: 'Balance', reconcile: 'Correct balance', actualBalance: 'Actual balance now',
  reconcileHint: 'Records an adjustment (not income or expense) so the balance matches reality.',
  wallet_in_use: 'This wallet has history. Archive it instead.', deleteWalletConfirm: 'Delete this wallet?', currencyLocked: 'Currency cannot change after creation.',

  // Categories
  categories: 'Categories', newCategory: 'New category', nameAr: 'Arabic name', parent: 'Parent category',

  // Budgets
  budgets: 'Budgets', newBudget: 'New budget', period: 'Period', period_weekly: 'Weekly', period_monthly: 'Monthly', period_yearly: 'Yearly',
  allExpenses: 'All expenses', rollover: 'Carry over unused amount', spent: 'Spent', remaining: 'Remaining', overBudget: 'Over by {a}',
  budget_needs_expense_category: 'Budgets need an expense category',

  // Savings
  savings: 'Savings goals', newGoal: 'New goal', target: 'Target', targetDate: 'Target date', saved: 'Saved', contribute: 'Add money',
  withdraw: 'Withdraw', perMonthNeeded: '{a} / month to reach it', goalWallet: 'Savings wallet', sourceWallet: 'From wallet', destWallet: 'To wallet',

  // Debts
  debts: 'Debts', newDebt: 'New debt', direction: 'Direction', dir_i_owe: 'I owe', dir_owed_to_me: 'Owed to me', counterparty: 'Person',
  openingDebt: 'Existing amount (no cash movement)', cashNow: 'Money moved now', dueDate: 'Due date', outstanding: 'Outstanding',
  repay: 'Record payment', increase: 'Add to debt', closed: 'Settled', repayment_exceeds_outstanding: 'Payment is more than the outstanding amount',
  debt_has_payments: 'This debt has payments; it cannot be deleted.', debt_currency_mismatch: 'Wallet currency must match the debt currency',

  // Recurring
  recurring: 'Recurring', newRule: 'New recurring item', frequency: 'Repeats', freq_daily: 'Daily', freq_weekly: 'Weekly', freq_monthly: 'Monthly', freq_yearly: 'Yearly',
  every: 'Every', startDate: 'Start date', endDate: 'End date', nextDate: 'Next', active: 'Active', paused: 'Paused', postedN: '{n} recurring items posted',

  // Rates
  rates: 'Exchange rates', newRate: 'New rate', rateLabel: '1 {a} = ? {b}', rate: 'Rate', ratesHint: 'Mizan never combines currencies without a rate you entered.',
  onlineRates: 'Online rate updates', onlineRatesHint: 'Off by default. When on, Mizan downloads public rates only when you tap Update. Only currency codes are sent — never your data. Note: official rates may differ from the market rate.',
  updateNow: 'Update now', updated: 'Updated {n} rates', networkError: 'Could not reach the rates service.',

  // Reports
  reports: 'Reports', cashFlow: 'Cash flow', byCategory: 'Spending by category', incomeByCategory: 'Income by category', last6Months: 'Last 6 months',
  forecastTitle: 'Balance forecast (90 days)', avgDaily: 'Avg daily net: {a}', reportCurrency: 'Report currency', from: 'From', to: 'To',
  incomplete: 'Some amounts were excluded because no exchange rate exists.',

  // More / Settings
  more: 'More', settings: 'Settings', security: 'Security', appearance: 'Appearance', language: 'Language', theme: 'Theme',
  theme_system: 'System', theme_light: 'Light', theme_dark: 'Dark', baseCurrency: 'Main currency', currencies: 'Currencies',
  autoLock: 'Auto-lock after leaving app', lock_0: 'Immediately', lock_30: '30 seconds', lock_60: '1 minute', lock_300: '5 minutes', lock_900: '15 minutes',
  biometrics: 'Fingerprint / face unlock', bioUnavailable: 'No biometrics enrolled on this phone',
  changeSecret: 'Change PIN / password', currentSecret: 'Current PIN / password', newRecoveryCode: 'New recovery code',
  blockScreenshots: 'Block screenshots', lockNow: 'Lock now', dailyLimitSetting: 'Daily spending limit',
  dataIntegrity: 'Check data integrity', integrityOk: 'All checks passed', integrityIssues: 'Problems found: {x}',
  auditLog: 'Change history', eraseAll: 'Erase all data', eraseConfirm: 'This permanently deletes all data on this phone. Type ERASE to confirm.',
  privacy: 'Privacy', privacyBody: 'No account. No cloud. No analytics, ads or tracking. Your data never leaves this phone unless you export a backup.',
  about: 'About', version: 'Version',
  restartForLanguage: 'The app will restart to apply the language.',

  // Backup
  backup: 'Backup & restore', createBackup: 'Create backup', backupPassword: 'Backup password', backupPasswordHint: 'Needed to restore. It cannot be recovered if lost.',
  saveTo: 'Save to…', shareBackup: 'Share / save via…', chooseFolder: 'Choose folder', backupCreated: 'Backup created',
  restore: 'Restore from backup', pickBackup: 'Choose backup file', verify: 'Verify backup', verifyOk: 'Backup is valid',
  restoreSummary: 'Backup from {d}: {w} wallets, {t} transactions, {b} budgets, {g} goals, {x} debts.',
  restoreWarning: 'Restoring REPLACES all current data. A safety backup of your current data will be saved first (encrypted with the same password).',
  typeRestore: 'Type RESTORE to confirm', restored: 'Restore complete', safetyBackupSaved: 'Safety backup saved: {f}',
  autoBackup: 'Scheduled local backup', auto_off: 'Off', auto_daily: 'Daily', auto_weekly: 'Weekly', keepLast: 'Keep last {n}',
  autoBackupNeedsPassword: 'Set a backup password for scheduled backups', lastBackup: 'Last: {d}', autoFolder: 'Also copy to folder',
  not_a_backup: 'This is not a Mizan backup file.', corrupt_backup: 'The backup file is damaged.', wrong_password_or_tampered: 'Wrong password, or the file was modified.',
  checksum_mismatch: 'Integrity check failed.', backup_from_newer_app: 'This backup is from a newer version of Mizan. Update the app first.',
  localBackups: 'Backups on this phone',

  // Export
  export: 'Export', exportPdf: 'PDF report', exportXlsx: 'Excel (.xlsx)', exportCsv: 'CSV', exportWarning: 'Exported files are NOT encrypted. Share them carefully.',
  transactionsTitle: 'Transactions', generated: 'Generated', privacyNoteExport: 'Generated offline by Mizan on this device.',

  // Errors
  error: 'Error', invalid_amount: 'Enter a valid amount', too_many_decimals: 'Too many decimal places', amount_must_be_positive: 'Amount must be more than zero',
  invalid_date: 'Invalid date (YYYY-MM-DD)', transfer_same_wallet: 'Choose two different wallets', transfer_needs_received_amount: 'Different currencies: enter the amount received',
  category_type_mismatch: 'Category type does not match', wallet_not_found: 'Wallet not found', invalid_rate: 'Invalid rate', unknown_error: 'Something went wrong',
  required: 'Required',

  // ---- v2 ----
  incomeSources: 'Income sources', newSource: 'New income source', editSource: 'Edit income source', sourceType: 'Source type',
  src_employment: 'Fixed employment', src_second_employment: 'Second employment', src_freelance: 'Freelance', src_project: 'Project-based',
  src_consulting: 'Consulting', src_business: 'Business', src_investment: 'Investment', src_bonus: 'Bonus', src_gift: 'Gift', src_other: 'Other',
  payer: 'Employer / client', expectedAmount: 'Expected amount', paymentDay: 'Payment day (1–31)', depositWallet: 'Usually paid into',
  freq_biweekly: 'Every 2 weeks', freq_quarterly: 'Quarterly', freq_irregular: 'Irregular', freq_once: 'One time', description: 'Description', notes: 'Notes',
  inactive: 'Inactive', received: 'Received', receivedThisMonth: 'Received this month', receivedThisYear: 'This year', expectedThisMonth: 'Expected this month',
  expectedNotCash: 'Expected income is never counted as available money until you record it as received.',
  salaryHistory: 'Salary history', newSalary: 'Salary change', effectiveFrom: 'Effective from', recordPayment: 'Record received payment',
  payments: 'Payments', lastPayment: 'Last payment', projects: 'Projects', newProject: 'New project', projectName: 'Project name', client: 'Client',
  agreedAmount: 'Agreed amount', outstandingAmount: 'Still owed to you', milestones: 'Payment milestones', addMilestone: 'Add milestone',
  status: 'Status', st_active: 'Active', st_on_hold: 'On hold', st_completed: 'Completed', st_cancelled: 'Cancelled', milestone: 'Milestone',
  compareSources: 'Compare sources', incomeBySourceTitle: 'Income by source', unlinked: 'Not linked to a source', share: 'Share',
  source: 'Income source', none_source: 'No source',
  allocation: 'Allocation', allocate: 'Distribute money', allocateIncome: 'Distribute this income', allocationCategories: 'Allocation purposes',
  newAllocationCategory: 'New purpose', kind_savings_alloc: 'Savings (moves money to a savings account)', kind_reserve_alloc: 'Reserve (sets money aside)',
  savingsWallet: 'Savings account', linkedExpenseCategory: 'Usual expense category', totalReceived: 'Total received', totalAllocated: 'Total allocated',
  unallocated: 'Unallocated', reserved: 'Reserved', available: 'Available', release: 'Release', releaseHint: 'Return reserved money to available',
  allocationNotExpense: 'Allocating is not spending: savings moves money between your own accounts, and reserves only set it aside.',
  template: 'Template', templates: 'Allocation templates', newTemplate: 'New template', saveAsTemplate: 'Save as template', applyTemplate: 'Apply template',
  percent: 'Percent', fixed: 'Fixed', forSalary: 'Salaries', forFreelance: 'Freelance', forAny: 'Any income', defaultTemplate: 'Use by default',
  apply: 'Apply', overAllocated: 'More than the amount available', allocationHistory: 'Allocation history', undo: 'Undo', fromAvailable: 'From available money',
  allocation_needs_wallet: 'Choose a savings account for this purpose first', allocation_exceeds_income: 'More than the unallocated part of this income',
  allocation_exceeds_available: 'More than your available money', release_exceeds_reserved: 'More than is reserved', template_over_100_percent: 'Percentages exceed 100%',
  edit_via_allocation: 'This transfer belongs to an allocation. Undo the allocation instead.', allocations_exceed_income: 'This income has more allocated than the new amount',
  income_has_allocations: 'Undo this income\'s allocations first', not_a_reserve: 'Not a reserve purpose', savings_needs_savings_wallet: 'Pick a wallet of type Savings',
  payFromReserve: 'Paid from reserve', merchant: 'Merchant / recipient', essential: 'Essential', nonEssential: 'Non-essential', refund: 'Refund',
  type_refund: 'Refund', refundHint: 'Money returned for a purchase. Reduces expenses; never counted as income.',
  savingsAccounts: 'Savings accounts', newSavingsAccount: 'New savings account', totalSavings: 'Total savings', deposit: 'Deposit', moveBetween: 'Move between savings',
  priority: 'Priority', savingsType: 'Savings type', sv_general: 'General', sv_emergency: 'Emergency', sv_car: 'Car', sv_house: 'House', sv_travel: 'Travel',
  sv_investment: 'Investment', sv_custom: 'Custom', savingsGrowth: 'Savings growth', goalsInAccounts: 'Goals', savings_from_savings: 'Use "Move between savings"',
  donations: 'Donations', newDonation: 'New donation', recipient: 'Recipient / organization', donationType: 'Donation type', paymentMethod: 'Payment method',
  dt_charity: 'Charity', dt_family: 'Family assistance', dt_emergency: 'Emergency assistance', dt_religious: 'Religious (zakat, sadaqah)', dt_general: 'General', dt_other: 'Other',
  donationsThisMonth: 'This month', donationsThisYear: 'This year', byRecipient: 'By recipient', byType: 'By type', donationsOverTime: 'Donations over time',
  donationTarget: 'Donation target', donationsAreExpenses: 'Paid donations are counted once, inside total expenses.',
  commitments: 'Bills & commitments', newCommitment: 'New bill / commitment', dueDate2: 'Due', pay: 'Pay', paid: 'Paid', remainingToPay: 'Remaining',
  overdue: 'Overdue', st_open: 'Open', st_paid: 'Paid', cancelCommitment: 'Cancel', reopen: 'Reopen', commitmentsHint: 'Unpaid bills are not expenses until you pay them.',
  payment_exceeds_remaining: 'More than the remaining amount', commitment_has_payments: 'This bill has payments; cancel it instead.',
  planning: 'Monthly plan', expectedIncome: 'Expected income', expectedExpenses: 'Expected expenses', debtRepayments: 'Debt repayments',
  savingsTarget: 'Savings target', incomeTarget: 'Income target (optional)', expenseTarget: 'Expense target (optional)', targets: 'Targets',
  expected: 'Expected', actual: 'Actual', difference: 'Difference', planVsActual: 'Plan vs actual', plannedNet: 'Planned leftover', editTargets: 'Edit targets',
  kindSalary: 'Salary', kindFreelance: 'Freelance', kindOther: 'Other income', kindBill: 'Bill', kindRecurring: 'Recurring', kindDebt: 'Debt',
  autoPost: 'Post automatically', autoPostHint: 'Only for movements that really happen by themselves (e.g. automatic bank debit). Otherwise income waits for your confirmation and bills become commitments.',
  pendingIncome: 'Waiting for confirmation', confirmReceived: 'Received', skip2: 'Skip',
  totalAssets: 'Total assets', availableBalance: 'Available balance', monthlyIncome: 'Income', monthlyExpenses: 'Expenses', monthlySavings: 'Saved',
  totalDonations: 'Donations', reservedMoney: 'Reserved', unallocatedMoney: 'Unallocated income', outstandingDebts: 'Debts I owe', cashBank: 'Cash & bank',
  period_month: 'Month', period_year: 'Year', period_custom: 'Custom', insights: 'Insights', allocationDistribution: 'Allocation distribution',
  expensesByCategory: 'Expenses by category', incomeVsExpenses: 'Income vs expenses', recordIncome: 'Income', recordExpense: 'Expense',
  smartAllocation: 'Suggest distribution after income', safetyBackups: 'Safety backups', restoreThis: 'Restore this',
  ins_total_income: 'Your total income this month is {a}.', ins_top_source: 'Your highest income source is {n} ({p}% of income).',
  ins_saved_pct: 'You saved {p}% of your income ({a}).', ins_donated: 'You donated {a} this month.', ins_expenses_up: 'Your actual expenses increased by {p}% vs last month.',
  ins_expenses_down: 'Your actual expenses decreased by {p}% vs last month.', ins_unallocated: 'You have {a} of unallocated income.',
  ins_can_save: 'You can safely allocate another {a} to savings.', ins_freelance_share: 'Freelance income is {p}% of your total income.',
  ins_upcoming: 'You have {n} commitment(s) due in the next 14 days ({a}).', ins_missing_rates: 'Add exchange rates for {c} to include them in totals.',
  ins_overcommitted: 'Your reserves exceed your cash by {a}.', noInsights: 'Insights appear once you record income and expenses.',
  essentialCategory: 'Essential expense', donationCategory: 'Counts as donation', income_source_has_payments: 'This source has payments. Mark it inactive instead.',
  project_has_payments: 'This project has payments; it cannot be deleted.', milestones_exceed_agreed: 'Milestones add up to more than the agreed amount',
  total: 'Total',
};
export type Dict = typeof en;
