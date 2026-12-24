import type {
  MoneyCategory,
  MoneyExpense,
  MoneyIncome,
  MoneyWeeklyBudget,
} from '../types/agenda';
import { addDaysIso, getMondayIso, MONTH_NAMES_FR, nowIso } from './agendaStore';
import { getAgendaDB } from './db';

function normalizeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function parseAriaryAmount(raw: string | number, options?: { allowZero?: boolean }): number {
  const num =
    typeof raw === 'number'
      ? raw
      : Number(
          String(raw)
            .replace(/\s|\u00a0|\u202f/g, '')
            .replace(/,/g, '.'),
        );
  if (!Number.isFinite(num)) {
    throw new Error('Montant en Ariary invalide.');
  }
  const rounded = Math.round(num);
  if (options?.allowZero ? rounded < 0 : rounded <= 0) {
    throw new Error(
      options?.allowZero
        ? 'Le budget doit être supérieur ou égal à 0 Ar.'
        : 'Le montant doit être supérieur à 0 Ar.',
    );
  }
  return rounded;
}

export function formatAriary(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${rounded < 0 ? '-' : ''}${absFormatted} Ar`;
}

export function getWeekEndIso(weekStartIso: string): string {
  return addDaysIso(getMondayIso(weekStartIso), 6);
}

export function isEndOfMonthNotice(isoDate: string): {
  isEnd: boolean;
  daysLeft: number;
  monthKey: string;
} {
  const [y, m, d] = isoDate.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const daysLeft = Math.max(0, lastDay - d);
  return {
    isEnd: daysLeft <= 2,
    daysLeft,
    monthKey: `${y}-${String(m).padStart(2, '0')}`,
  };
}

export function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (m <= 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function formatMonthLabelFr(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTH_NAMES_FR[(m || 1) - 1] || ''} ${y}`.trim();
}

export function formatShortDateFr(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return d && m && y ? `${d}/${m}/${y}` : isoDate;
}

function validateIsoDate(date: string): string {
  const clean = (date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new Error('Date invalide (attendue : AAAA-MM-JJ).');
  }
  return clean;
}

// --- Budgets hebdomadaires (lundi → dimanche) ---

export async function listMoneyBudgets(): Promise<MoneyWeeklyBudget[]> {
  const db = await getAgendaDB();
  const rows = await db.getAll('money_budgets');
  return rows.sort((a, b) => b.week_start.localeCompare(a.week_start));
}

export function findSuggestedBudgetForWeek(
  weekStartInput: string,
  budgets: MoneyWeeklyBudget[],
): { amount_ar: number; from_week_start: string } | null {
  const weekStart = getMondayIso(weekStartInput);
  const previous = budgets
    .filter((b) => b.week_start < weekStart)
    .sort((a, b) => b.week_start.localeCompare(a.week_start));
  if (previous.length === 0) return null;
  return {
    amount_ar: previous[0].amount_ar,
    from_week_start: previous[0].week_start,
  };
}

export async function setWeeklyBudget(
  weekStartInput: string,
  amountInput: number | string,
): Promise<MoneyWeeklyBudget> {
  const weekStart = getMondayIso(validateIsoDate(weekStartInput));
  const amount = parseAriaryAmount(amountInput, { allowZero: true });
  const db = await getAgendaDB();
  const existing = await db.get('money_budgets', weekStart);
  const ts = nowIso();
  const record: MoneyWeeklyBudget = {
    week_start: weekStart,
    amount_ar: amount,
    created_at: existing?.created_at || ts,
    updated_at: ts,
  };
  await db.put('money_budgets', record);
  return record;
}

// --- Choix / catégories de dépenses ---

export async function listMoneyCategories(options?: {
  includeHidden?: boolean;
}): Promise<MoneyCategory[]> {
  const db = await getAgendaDB();
  const rows = await db.getAll('money_categories');
  const filtered = options?.includeHidden ? rows : rows.filter((c) => !c.is_hidden);
  return filtered.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/**
 * Retourne un choix existant (en le réaffichant automatiquement s'il était masqué)
 * ou en crée un nouveau sans jamais dupliquer un nom (insensible à la casse/accents).
 */
export async function ensureMoneyCategory(rawName: string): Promise<{
  category: MoneyCategory;
  created: boolean;
  unhidden: boolean;
}> {
  const cleanName = rawName.trim().replace(/\s+/g, ' ');
  if (!cleanName) {
    throw new Error('Choisis ou écris un choix de dépense.');
  }
  const needle = normalizeKey(cleanName);
  const db = await getAgendaDB();
  const all = await db.getAll('money_categories');
  const existing = all.find((c) => normalizeKey(c.name) === needle);
  const ts = nowIso();

  if (existing) {
    if (existing.is_hidden) {
      const unhidden: MoneyCategory = {
        ...existing,
        is_hidden: 0,
        updated_at: ts,
      };
      await db.put('money_categories', unhidden);
      return { category: unhidden, created: false, unhidden: true };
    }
    return { category: existing, created: false, unhidden: false };
  }

  const created: MoneyCategory = {
    id: makeId('mcat'),
    name: cleanName,
    is_hidden: 0,
    created_at: ts,
    updated_at: ts,
  };
  await db.put('money_categories', created);
  return { category: created, created: true, unhidden: false };
}

export async function renameMoneyCategory(
  categoryId: string,
  newNameRaw: string,
): Promise<MoneyCategory> {
  const cleanName = newNameRaw.trim().replace(/\s+/g, ' ');
  if (!cleanName) {
    throw new Error('Le nom du choix ne peut pas être vide.');
  }
  const db = await getAgendaDB();
  const existing = await db.get('money_categories', categoryId);
  if (!existing) throw new Error('Choix introuvable.');

  const all = await db.getAll('money_categories');
  const needle = normalizeKey(cleanName);
  const conflict = all.find((c) => c.id !== categoryId && normalizeKey(c.name) === needle);
  if (conflict) {
    throw new Error(`Le choix « ${conflict.name} » existe déjà.`);
  }

  const updated: MoneyCategory = {
    ...existing,
    name: cleanName,
    updated_at: nowIso(),
  };
  await db.put('money_categories', updated);
  return updated;
}

export async function setMoneyCategoryHidden(
  categoryId: string,
  hidden: boolean,
): Promise<MoneyCategory> {
  const db = await getAgendaDB();
  const existing = await db.get('money_categories', categoryId);
  if (!existing) throw new Error('Choix introuvable.');
  const updated: MoneyCategory = {
    ...existing,
    is_hidden: hidden ? 1 : 0,
    updated_at: nowIso(),
  };
  await db.put('money_categories', updated);
  return updated;
}

// --- Dépenses ---

export async function listMoneyExpenses(): Promise<MoneyExpense[]> {
  const db = await getAgendaDB();
  const rows = await db.getAll('money_expenses');
  return rows.sort(
    (a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at),
  );
}

export async function addMoneyExpense(input: {
  amount_ar: number | string;
  date: string;
  category_id?: string;
  category_name?: string;
  note?: string;
}): Promise<{
  expense: MoneyExpense;
  category: MoneyCategory;
  categoryCreated: boolean;
  categoryUnhidden: boolean;
}> {
  const amount = parseAriaryAmount(input.amount_ar);
  const date = validateIsoDate(input.date);

  let category: MoneyCategory | undefined;
  let categoryCreated = false;
  let categoryUnhidden = false;

  const db = await getAgendaDB();
  if (input.category_name && input.category_name.trim()) {
    const ensured = await ensureMoneyCategory(input.category_name);
    category = ensured.category;
    categoryCreated = ensured.created;
    categoryUnhidden = ensured.unhidden;
  } else if (input.category_id) {
    category = await db.get('money_categories', input.category_id);
    if (!category) throw new Error('Choix introuvable.');
    if (category.is_hidden) {
      category = { ...category, is_hidden: 0, updated_at: nowIso() };
      await db.put('money_categories', category);
      categoryUnhidden = true;
    }
  } else {
    throw new Error('Choisis ou écris un choix de dépense.');
  }

  const ts = nowIso();
  const expense: MoneyExpense = {
    id: makeId('mexp'),
    amount_ar: amount,
    date,
    category_id: category.id,
    note: (input.note || '').trim(),
    created_at: ts,
    updated_at: ts,
  };
  await db.put('money_expenses', expense);
  return { expense, category, categoryCreated, categoryUnhidden };
}

export async function updateMoneyExpense(
  id: string,
  patch: {
    amount_ar?: number | string;
    date?: string;
    category_id?: string;
    category_name?: string;
    note?: string;
  },
): Promise<MoneyExpense> {
  const db = await getAgendaDB();
  const existing = await db.get('money_expenses', id);
  if (!existing) throw new Error('Dépense introuvable.');

  let nextCategoryId = existing.category_id;
  if (patch.category_name && patch.category_name.trim()) {
    const ensured = await ensureMoneyCategory(patch.category_name);
    nextCategoryId = ensured.category.id;
  } else if (patch.category_id) {
    const found = await db.get('money_categories', patch.category_id);
    if (!found) throw new Error('Choix introuvable.');
    nextCategoryId = found.id;
  }

  const updated: MoneyExpense = {
    ...existing,
    amount_ar:
      patch.amount_ar !== undefined ? parseAriaryAmount(patch.amount_ar) : existing.amount_ar,
    date: patch.date !== undefined ? validateIsoDate(patch.date) : existing.date,
    category_id: nextCategoryId,
    note: patch.note !== undefined ? patch.note.trim() : existing.note,
    updated_at: nowIso(),
  };
  await db.put('money_expenses', updated);
  return updated;
}

export async function deleteMoneyExpense(id: string): Promise<void> {
  const db = await getAgendaDB();
  await db.delete('money_expenses', id);
}

// --- Argent reçu & solde (totalement indépendants du budget et des dépenses) ---

export async function listMoneyIncome(): Promise<MoneyIncome[]> {
  const db = await getAgendaDB();
  const rows = await db.getAll('money_income');
  return rows.sort(
    (a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at),
  );
}

export async function addMoneyIncome(input: {
  amount_ar: number | string;
  date: string;
  description: string;
}): Promise<MoneyIncome> {
  const amount = parseAriaryAmount(input.amount_ar);
  const date = validateIsoDate(input.date);
  const description = (input.description || '').trim();
  if (!description) {
    throw new Error('Ajoute une description pour cet argent reçu.');
  }
  const ts = nowIso();
  const entry: MoneyIncome = {
    id: makeId('minc'),
    amount_ar: amount,
    date,
    description,
    created_at: ts,
    updated_at: ts,
  };
  const db = await getAgendaDB();
  await db.put('money_income', entry);
  return entry;
}

export async function updateMoneyIncome(
  id: string,
  patch: { amount_ar?: number | string; date?: string; description?: string },
): Promise<MoneyIncome> {
  const db = await getAgendaDB();
  const existing = await db.get('money_income', id);
  if (!existing) throw new Error('Entrée d’argent introuvable.');
  const nextDesc = patch.description !== undefined ? patch.description.trim() : existing.description;
  if (!nextDesc) {
    throw new Error('La description ne peut pas être vide.');
  }
  const updated: MoneyIncome = {
    ...existing,
    amount_ar:
      patch.amount_ar !== undefined ? parseAriaryAmount(patch.amount_ar) : existing.amount_ar,
    date: patch.date !== undefined ? validateIsoDate(patch.date) : existing.date,
    description: nextDesc,
    updated_at: nowIso(),
  };
  await db.put('money_income', updated);
  return updated;
}

export async function deleteMoneyIncome(id: string): Promise<void> {
  const db = await getAgendaDB();
  await db.delete('money_income', id);
}

// --- Calculs purs (semaine, solde, historique, bilan mensuel) ---

export interface WeeklyMoneySummary {
  week_start: string;
  week_end: string;
  confirmed_budget_ar: number | null;
  suggested_budget_ar: number | null;
  suggested_from_week: string | null;
  /** Budget utilisé pour calculer le reste (confirmé, ou sinon proposé pour ne rien bloquer) */
  reference_budget_ar: number | null;
  is_budget_confirmed: boolean;
  total_spent_ar: number;
  remaining_ar: number | null;
  overspent_ar: number;
  expenses: MoneyExpense[];
}

export function computeWeeklyMoneySummary(
  weekStartInput: string,
  budgets: MoneyWeeklyBudget[],
  allExpenses: MoneyExpense[],
): WeeklyMoneySummary {
  const weekStart = getMondayIso(weekStartInput);
  const weekEnd = addDaysIso(weekStart, 6);
  const confirmed = budgets.find((b) => b.week_start === weekStart) ?? null;
  const suggested = confirmed ? null : findSuggestedBudgetForWeek(weekStart, budgets);
  const expenses = allExpenses
    .filter((e) => e.date >= weekStart && e.date <= weekEnd)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  const totalSpent = expenses.reduce((sum, e) => sum + e.amount_ar, 0);

  const referenceBudget = confirmed ? confirmed.amount_ar : suggested ? suggested.amount_ar : null;
  const remaining = referenceBudget !== null ? referenceBudget - totalSpent : null;
  const overspent = remaining !== null && remaining < 0 ? Math.abs(remaining) : 0;

  return {
    week_start: weekStart,
    week_end: weekEnd,
    confirmed_budget_ar: confirmed ? confirmed.amount_ar : null,
    suggested_budget_ar: suggested ? suggested.amount_ar : null,
    suggested_from_week: suggested ? suggested.from_week_start : null,
    reference_budget_ar: referenceBudget,
    is_budget_confirmed: Boolean(confirmed),
    total_spent_ar: totalSpent,
    remaining_ar: remaining,
    overspent_ar: overspent,
    expenses,
  };
}

export function computeTotalBalance(allIncome: MoneyIncome[]): number {
  return allIncome.reduce((sum, inc) => sum + inc.amount_ar, 0);
}

export function listWeeklyHistorySummaries(
  budgets: MoneyWeeklyBudget[],
  allExpenses: MoneyExpense[],
): WeeklyMoneySummary[] {
  const weekSet = new Set<string>();
  for (const b of budgets) weekSet.add(getMondayIso(b.week_start));
  for (const e of allExpenses) weekSet.add(getMondayIso(e.date));
  return Array.from(weekSet)
    .sort((a, b) => b.localeCompare(a))
    .map((wk) => computeWeeklyMoneySummary(wk, budgets, allExpenses));
}

export interface MonthlyCategoryBreakdown {
  category_id: string;
  name: string;
  total_ar: number;
  count: number;
  share_percent: number;
}

export interface MonthlyWeekBreakdown {
  week_start: string;
  week_end: string;
  total_ar: number;
  count: number;
  /** Vrai si la semaine lundi-dimanche déborde sur un autre mois */
  crosses_month_boundary: boolean;
}

export interface MonthlyMoneyReport {
  month_key: string;
  previous_month_key: string;
  total_spent_ar: number;
  previous_total_spent_ar: number;
  diff_vs_previous_ar: number;
  diff_vs_previous_percent: number | null;
  expenses: MoneyExpense[];
  by_category: MonthlyCategoryBreakdown[];
  by_week: MonthlyWeekBreakdown[];
  /** Séparé strictement des dépenses : jamais soustrait */
  income_received_month_ar: number;
  income_entries_month: MoneyIncome[];
  total_balance_ar: number;
}

/**
 * Attribue strictement chaque dépense (et entrée d'argent) au mois de sa DATE réelle
 * (`YYYY-MM`), même si sa semaine lundi-dimanche chevauche deux mois.
 */
export function computeMonthlyMoneyReport(
  monthKey: string,
  categories: MoneyCategory[],
  allExpenses: MoneyExpense[],
  allIncome: MoneyIncome[],
): MonthlyMoneyReport {
  const prevKey = getPreviousMonthKey(monthKey);
  const catNameById = new Map(categories.map((c) => [c.id, c.name]));

  const expenses = allExpenses
    .filter((e) => e.date.slice(0, 7) === monthKey)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  const prevExpenses = allExpenses.filter((e) => e.date.slice(0, 7) === prevKey);

  const totalSpent = expenses.reduce((sum, e) => sum + e.amount_ar, 0);
  const prevTotalSpent = prevExpenses.reduce((sum, e) => sum + e.amount_ar, 0);
  const diffAr = totalSpent - prevTotalSpent;
  const diffPct =
    prevTotalSpent > 0 ? Math.round((diffAr / prevTotalSpent) * 1000) / 10 : null;

  // Ventilation par choix
  const catTotals = new Map<string, { total: number; count: number }>();
  for (const e of expenses) {
    const cur = catTotals.get(e.category_id) || { total: 0, count: 0 };
    cur.total += e.amount_ar;
    cur.count += 1;
    catTotals.set(e.category_id, cur);
  }
  const byCategory: MonthlyCategoryBreakdown[] = Array.from(catTotals.entries())
    .map(([category_id, info]) => ({
      category_id,
      name: catNameById.get(category_id) || 'Choix supprimé',
      total_ar: info.total,
      count: info.count,
      share_percent: totalSpent > 0 ? Math.round((info.total / totalSpent) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total_ar - a.total_ar || a.name.localeCompare(b.name, 'fr'));

  // Ventilation par semaine (uniquement les dépenses datées dans `monthKey`)
  const weekTotals = new Map<string, { total: number; count: number }>();
  for (const e of expenses) {
    const wk = getMondayIso(e.date);
    const cur = weekTotals.get(wk) || { total: 0, count: 0 };
    cur.total += e.amount_ar;
    cur.count += 1;
    weekTotals.set(wk, cur);
  }
  const byWeek: MonthlyWeekBreakdown[] = Array.from(weekTotals.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week_start, info]) => {
      const week_end = addDaysIso(week_start, 6);
      const crosses = week_start.slice(0, 7) !== monthKey || week_end.slice(0, 7) !== monthKey;
      return {
        week_start,
        week_end,
        total_ar: info.total,
        count: info.count,
        crosses_month_boundary: crosses,
      };
    });

  // Argent reçu & solde : affichés à part, JAMAIS soustraits aux dépenses
  const incomeEntriesMonth = allIncome
    .filter((i) => i.date.slice(0, 7) === monthKey)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  const incomeMonthAr = incomeEntriesMonth.reduce((sum, i) => sum + i.amount_ar, 0);
  const totalBalance = computeTotalBalance(allIncome);

  return {
    month_key: monthKey,
    previous_month_key: prevKey,
    total_spent_ar: totalSpent,
    previous_total_spent_ar: prevTotalSpent,
    diff_vs_previous_ar: diffAr,
    diff_vs_previous_percent: diffPct,
    expenses,
    by_category: byCategory,
    by_week: byWeek,
    income_received_month_ar: incomeMonthAr,
    income_entries_month: incomeEntriesMonth,
    total_balance_ar: totalBalance,
  };
}
