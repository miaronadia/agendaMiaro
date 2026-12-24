import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  History,
  PiggyBank,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  MoneyCategory,
  MoneyExpense,
  MoneyIncome,
  MoneyWeeklyBudget,
} from '../types/agenda';
import { addDaysIso, getMondayIso } from '../services/agendaStore';
import {
  addMoneyExpense,
  addMoneyIncome,
  computeMonthlyMoneyReport,
  computeTotalBalance,
  computeWeeklyMoneySummary,
  deleteMoneyExpense,
  deleteMoneyIncome,
  ensureMoneyCategory,
  formatAriary,
  formatMonthLabelFr,
  formatShortDateFr,
  getPreviousMonthKey,
  isEndOfMonthNotice,
  listMoneyBudgets,
  listMoneyCategories,
  listMoneyExpenses,
  listMoneyIncome,
  listWeeklyHistorySummaries,
  renameMoneyCategory,
  setMoneyCategoryHidden,
  setWeeklyBudget,
  updateMoneyExpense,
  updateMoneyIncome,
} from '../services/moneyStore';

interface MoneySectionProps {
  todayIso: string;
  refreshToken?: number;
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
}

type MoneySubTab = 'budget' | 'balance' | 'report';

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function MoneySection({
  todayIso,
  refreshToken = 0,
  onStatus,
  onError,
}: MoneySectionProps) {
  const [subTab, setSubTab] = useState<MoneySubTab>('budget');
  const [loading, setLoading] = useState(true);

  const [budgets, setBudgets] = useState<MoneyWeeklyBudget[]>([]);
  const [categories, setCategories] = useState<MoneyCategory[]>([]);
  const [expenses, setExpenses] = useState<MoneyExpense[]>([]);
  const [income, setIncome] = useState<MoneyIncome[]>([]);

  // Sélection semaine (lundi) & mois
  const [selectedWeekStart, setSelectedWeekStart] = useState(() => getMondayIso(todayIso));
  const [selectedMonthKey, setSelectedMonthKey] = useState(() => todayIso.slice(0, 7));

  // Formulaire budget hebdo
  const [budgetDraft, setBudgetDraft] = useState('');
  const [editingBudget, setEditingBudget] = useState(false);

  // Formulaire dépense
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayIso);
  const [expSelectedCatId, setExpSelectedCatId] = useState<string>('');
  const [expNewCatName, setExpNewCatName] = useState('');
  const [expNote, setExpNote] = useState('');
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<string | null>(null);

  // Gestion des choix (renommer / masquer)
  const [showCatManager, setShowCatManager] = useState(false);
  const [showHiddenCats, setShowHiddenCats] = useState(false);
  const [renamingCatId, setRenamingCatId] = useState<string | null>(null);
  const [renameCatDraft, setRenameCatDraft] = useState('');

  // Formulaire argent reçu (totalement indépendant)
  const [incAmount, setIncAmount] = useState('');
  const [incDate, setIncDate] = useState(todayIso);
  const [incDescription, setIncDescription] = useState('');
  const [editingIncomeId, setEditingIncomeId] = useState<string | null>(null);
  const [confirmDeleteIncomeId, setConfirmDeleteIncomeId] = useState<string | null>(null);

  const [showWeekHistory, setShowWeekHistory] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [b, c, e, i] = await Promise.all([
        listMoneyBudgets(),
        listMoneyCategories({ includeHidden: true }),
        listMoneyExpenses(),
        listMoneyIncome(),
      ]);
      setBudgets(b);
      setCategories(c);
      setExpenses(e);
      setIncome(i);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur chargement Mon argent.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshToken]);

  const activeCategories = useMemo(
    () => categories.filter((c) => !c.is_hidden),
    [categories],
  );
  const hiddenCategories = useMemo(
    () => categories.filter((c) => Boolean(c.is_hidden)),
    [categories],
  );
  const catNameById = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const weekSummary = useMemo(
    () => computeWeeklyMoneySummary(selectedWeekStart, budgets, expenses),
    [selectedWeekStart, budgets, expenses],
  );
  const weekHistory = useMemo(
    () => listWeeklyHistorySummaries(budgets, expenses),
    [budgets, expenses],
  );
  const totalBalance = useMemo(() => computeTotalBalance(income), [income]);
  const monthlyReport = useMemo(
    () => computeMonthlyMoneyReport(selectedMonthKey, categories, expenses, income),
    [selectedMonthKey, categories, expenses, income],
  );
  const endOfMonthNotice = useMemo(() => isEndOfMonthNotice(todayIso), [todayIso]);

  useEffect(() => {
    if (!editingBudget) {
      if (weekSummary.confirmed_budget_ar !== null) {
        setBudgetDraft(String(weekSummary.confirmed_budget_ar));
      } else if (weekSummary.suggested_budget_ar !== null) {
        setBudgetDraft(String(weekSummary.suggested_budget_ar));
      } else {
        setBudgetDraft('');
      }
    }
  }, [weekSummary.confirmed_budget_ar, weekSummary.suggested_budget_ar, selectedWeekStart, editingBudget]);

  const handleSaveBudget = async (e?: React.FormEvent) => {
    e?.preventDefault();
    try {
      const saved = await setWeeklyBudget(selectedWeekStart, budgetDraft);
      setEditingBudget(false);
      await loadAll();
      onStatus?.(
        `Budget de la semaine du ${formatShortDateFr(saved.week_start)} enregistré : ${formatAriary(saved.amount_ar)}.`,
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur enregistrement du budget.');
    }
  };

  const resetExpenseForm = () => {
    setEditingExpenseId(null);
    setExpAmount('');
    setExpDate(todayIso);
    setExpSelectedCatId('');
    setExpNewCatName('');
    setExpNote('');
  };

  const handleSubmitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const trimmedNew = expNewCatName.trim();
      if (editingExpenseId) {
        await updateMoneyExpense(editingExpenseId, {
          amount_ar: expAmount,
          date: expDate,
          category_name: trimmedNew || undefined,
          category_id: !trimmedNew ? expSelectedCatId || undefined : undefined,
          note: expNote,
        });
        resetExpenseForm();
        await loadAll();
        onStatus?.('Dépense modifiée et totaux recalculés.');
        return;
      }

      const res = await addMoneyExpense({
        amount_ar: expAmount,
        date: expDate,
        category_name: trimmedNew || undefined,
        category_id: !trimmedNew ? expSelectedCatId || undefined : undefined,
        note: expNote,
      });

      // Aligner automatiquement la semaine affichée sur la date saisie si différente
      const expWeek = getMondayIso(res.expense.date);
      if (expWeek !== selectedWeekStart) {
        setSelectedWeekStart(expWeek);
      }

      resetExpenseForm();
      await loadAll();

      const catInfo = res.categoryUnhidden
        ? ` (choix « ${res.category.name} » réaffiché sans doublon)`
        : res.categoryCreated
          ? ` (nouveau choix « ${res.category.name} » ajouté)`
          : '';
      onStatus?.(
        `Dépense de ${formatAriary(res.expense.amount_ar)} enregistrée${catInfo}. Le solde reste inchangé.`,
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur enregistrement dépense.');
    }
  };

  const startEditExpense = (exp: MoneyExpense) => {
    setEditingExpenseId(exp.id);
    setExpAmount(String(exp.amount_ar));
    setExpDate(exp.date);
    setExpSelectedCatId(exp.category_id);
    setExpNewCatName('');
    setExpNote(exp.note || '');
    setSubTab('budget');
  };

  const handleRenameCategory = async (catId: string) => {
    try {
      const updated = await renameMoneyCategory(catId, renameCatDraft);
      setRenamingCatId(null);
      setRenameCatDraft('');
      await loadAll();
      onStatus?.(`Choix renommé en « ${updated.name} ».`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur renommage du choix.');
    }
  };

  const handleToggleCategoryHidden = async (cat: MoneyCategory) => {
    try {
      const nextHidden = !cat.is_hidden;
      await setMoneyCategoryHidden(cat.id, nextHidden);
      if (nextHidden && expSelectedCatId === cat.id) {
        setExpSelectedCatId('');
      }
      await loadAll();
      onStatus?.(
        nextHidden
          ? `Choix « ${cat.name} » masqué (réaffiche-le ici ou en le retapant).`
          : `Choix « ${cat.name} » réaffiché.`,
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur mise à jour du choix.');
    }
  };

  const handleQuickAddCategory = async () => {
    try {
      const res = await ensureMoneyCategory(expNewCatName);
      setExpSelectedCatId(res.category.id);
      setExpNewCatName('');
      await loadAll();
      onStatus?.(
        res.unhidden
          ? `Choix « ${res.category.name} » réaffiché et sélectionné (sans doublon).`
          : res.created
            ? `Nouveau choix « ${res.category.name} » ajouté et sélectionné.`
            : `Choix « ${res.category.name} » déjà existant et sélectionné.`,
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur ajout du choix.');
    }
  };

  const resetIncomeForm = () => {
    setEditingIncomeId(null);
    setIncAmount('');
    setIncDate(todayIso);
    setIncDescription('');
  };

  const handleSubmitIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingIncomeId) {
        await updateMoneyIncome(editingIncomeId, {
          amount_ar: incAmount,
          date: incDate,
          description: incDescription,
        });
        resetIncomeForm();
        await loadAll();
        onStatus?.('Entrée d’argent modifiée et solde recalculé.');
        return;
      }
      const created = await addMoneyIncome({
        amount_ar: incAmount,
        date: incDate,
        description: incDescription,
      });
      resetIncomeForm();
      await loadAll();
      onStatus?.(
        `+${formatAriary(created.amount_ar)} ajouté au solde. Le budget hebdomadaire reste inchangé.`,
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur enregistrement argent reçu.');
    }
  };

  const startEditIncome = (inc: MoneyIncome) => {
    setEditingIncomeId(inc.id);
    setIncAmount(String(inc.amount_ar));
    setIncDate(inc.date);
    setIncDescription(inc.description);
    setSubTab('balance');
  };

  const isCurrentWeek = selectedWeekStart === getMondayIso(todayIso);
  const progressPct =
    weekSummary.reference_budget_ar && weekSummary.reference_budget_ar > 0
      ? Math.min(100, Math.round((weekSummary.total_spent_ar / weekSummary.reference_budget_ar) * 100))
      : 0;
  const maxCategoryAr = Math.max(
    1,
    ...monthlyReport.by_category.map((c) => c.total_ar),
  );

  if (loading) {
    return (
      <div className="agenda-card p-6 text-center text-xs font-semibold text-[#8B6B79] dark:text-pink-200/75">
        Chargement de « Mon argent »...
      </div>
    );
  }

  return (
    <section className="space-y-4">
      {/* En-tête + sous-onglets indépendants */}
      <div className="agenda-card p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFE4F0] text-[#BE185D] dark:bg-pink-950/70 dark:text-pink-200">
              <Wallet className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-[#3D1828] dark:text-pink-50">
                Mon argent (Ar)
              </h2>
              <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
                Module indépendant : budget de consommation et solde totalement séparés.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedMonthKey(todayIso.slice(0, 7));
              setSubTab('report');
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#EFE7FF] px-3.5 py-1.5 text-xs font-bold text-[#6D28D9] dark:bg-violet-950/60 dark:text-violet-200"
          >
            <BarChart3 className="h-3.5 w-3.5" /> Bilan mensuel
          </button>
        </div>

        {/* Signalement discret en fin de mois */}
        {endOfMonthNotice.isEnd && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200/90 bg-indigo-50/90 px-3.5 py-2.5 text-xs text-indigo-950 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-100">
            <span>
              <strong>Fin de mois proche</strong> (
              {endOfMonthNotice.daysLeft === 0
                ? "dernier jour du mois"
                : `${endOfMonthNotice.daysLeft} jour(s) restant(s)`}
              ) : pense à consulter le bilan de{' '}
              <strong>{formatMonthLabelFr(endOfMonthNotice.monthKey)}</strong>.
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedMonthKey(endOfMonthNotice.monthKey);
                setSubTab('report');
              }}
              className="min-h-[34px] rounded-full bg-indigo-600 px-3 py-1 text-[11px] font-bold text-white"
            >
              Voir le bilan
            </button>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 text-xs">
          {(
            [
              { id: 'budget', label: 'Budget & Dépenses', icon: Wallet },
              { id: 'balance', label: 'Solde (Reçu)', icon: PiggyBank },
              { id: 'report', label: 'Bilan mensuel', icon: BarChart3 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-2xl px-2 py-2 font-extrabold transition ${
                  active
                    ? 'bg-gradient-to-r from-[#FF639B] to-[#DB2777] text-white shadow-sm'
                    : 'bg-[#FFF0F6] text-[#6E2346] hover:bg-pink-100 dark:bg-[#2C1623] dark:text-pink-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SOUS-VUE 1 : BUDGET DE CONSOMMATION HEBDOMADAIRE (LUNDI -> DIMANCHE) */}
      {subTab === 'budget' && (
        <div className="space-y-4">
          {/* Navigation semaine + résumé immédiat */}
          <div className="agenda-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingBudget(false);
                    setSelectedWeekStart(addDaysIso(selectedWeekStart, -7));
                  }}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                  aria-label="Semaine précédente"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="px-1 text-center">
                  <p className="text-xs font-extrabold text-[#3D1828] dark:text-pink-50">
                    Lun. {formatShortDateFr(weekSummary.week_start)} – Dim.{' '}
                    {formatShortDateFr(weekSummary.week_end)}
                  </p>
                  <p className="text-[11px] font-semibold text-[#8B6B79] dark:text-pink-200/75">
                    {isCurrentWeek ? 'Semaine en cours' : 'Autre semaine'} • Aucun report auto
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingBudget(false);
                    setSelectedWeekStart(addDaysIso(selectedWeekStart, 7));
                  }}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                  aria-label="Semaine suivante"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              {!isCurrentWeek && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingBudget(false);
                    setSelectedWeekStart(getMondayIso(todayIso));
                  }}
                  className="agenda-soft-pill min-h-[36px] text-[11px]"
                >
                  Cette semaine
                </button>
              )}
            </div>

            {/* Alerte dépassement */}
            {weekSummary.overspent_ar > 0 && (
              <div
                role="alert"
                className="flex items-center gap-2.5 rounded-2xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-extrabold text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Dépassement du budget de{' '}
                  <strong>{formatAriary(weekSummary.overspent_ar)}</strong> cette semaine !
                </span>
              </div>
            )}

            {/* Proposition non bloquante si aucun budget confirmé pour cette semaine */}
            {!weekSummary.is_budget_confirmed && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-100">
                <span>
                  {weekSummary.suggested_budget_ar !== null ? (
                    <>
                      Budget non confirmé : proposition de{' '}
                      <strong>{formatAriary(weekSummary.suggested_budget_ar)}</strong> (semaine du{' '}
                      {formatShortDateFr(weekSummary.suggested_from_week || '')}). Tu peux déjà
                      ajouter tes dépenses.
                    </>
                  ) : (
                    <>
                      Aucun budget défini pour cette semaine. Tu peux le saisir ci-dessous ou
                      ajouter directement tes dépenses.
                    </>
                  )}
                </span>
                {weekSummary.suggested_budget_ar !== null && (
                  <button
                    type="button"
                    onClick={async () => {
                      await setWeeklyBudget(selectedWeekStart, weekSummary.suggested_budget_ar!);
                      setEditingBudget(false);
                      await loadAll();
                      onStatus?.(
                        `Budget confirmé à ${formatAriary(weekSummary.suggested_budget_ar!)} pour cette semaine.`,
                      );
                    }}
                    className="min-h-[34px] rounded-full bg-amber-600 px-3 py-1 text-[11px] font-bold text-white"
                  >
                    Confirmer {formatAriary(weekSummary.suggested_budget_ar)}
                  </button>
                )}
              </div>
            )}

            {/* 3 indicateurs immédiats : Budget / Dépensé / Reste */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="agenda-subcard p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#8B6B79] dark:text-pink-200/75">
                  {weekSummary.is_budget_confirmed ? 'Budget' : 'Proposé'}
                </p>
                <p className="mt-1 text-sm font-extrabold tabular-nums text-[#3D1828] dark:text-pink-50 break-words">
                  {weekSummary.reference_budget_ar !== null
                    ? formatAriary(weekSummary.reference_budget_ar)
                    : '—'}
                </p>
              </div>
              <div className="agenda-subcard p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#8B6B79] dark:text-pink-200/75">
                  Dépensé
                </p>
                <p className="mt-1 text-sm font-extrabold tabular-nums text-[#BE185D] dark:text-pink-300 break-words">
                  {formatAriary(weekSummary.total_spent_ar)}
                </p>
              </div>
              <div
                className={`rounded-[20px] border p-3 ${
                  weekSummary.remaining_ar !== null && weekSummary.remaining_ar < 0
                    ? 'border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/60'
                    : 'border-emerald-200/80 bg-emerald-50/80 dark:border-emerald-800/50 dark:bg-emerald-950/40'
                }`}
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#6E2346] dark:text-pink-200/80">
                  Reste
                </p>
                <p
                  className={`mt-1 text-sm font-extrabold tabular-nums break-words ${
                    weekSummary.remaining_ar !== null && weekSummary.remaining_ar < 0
                      ? 'text-rose-700 dark:text-rose-200'
                      : 'text-emerald-800 dark:text-emerald-200'
                  }`}
                >
                  {weekSummary.remaining_ar !== null
                    ? formatAriary(weekSummary.remaining_ar)
                    : '—'}
                </p>
              </div>
            </div>

            {weekSummary.reference_budget_ar !== null && weekSummary.reference_budget_ar > 0 && (
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-pink-100 dark:bg-pink-950/70">
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ${
                    weekSummary.overspent_ar > 0
                      ? 'bg-rose-600'
                      : progressPct >= 85
                        ? 'bg-amber-500'
                        : 'bg-gradient-to-r from-[#FF639B] to-[#DB2777]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}

            {/* Saisie / modification du budget de la semaine */}
            <form onSubmit={handleSaveBudget} className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-bold text-[#6E2346] dark:text-pink-200">
                Budget semaine (Ar) :
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={budgetDraft}
                onFocus={() => setEditingBudget(true)}
                onChange={(e) => {
                  setEditingBudget(true);
                  setBudgetDraft(e.target.value);
                }}
                placeholder="Ex : 100000"
                className="min-h-[40px] w-36 rounded-xl border border-pink-200/80 bg-[#FFF8FB] px-3 text-xs font-extrabold tabular-nums text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
              <button type="submit" className="agenda-pill-btn min-h-[40px] px-4 py-1.5">
                <Check className="h-3.5 w-3.5" />
                {weekSummary.is_budget_confirmed ? 'Modifier' : 'Enregistrer budget'}
              </button>
              <button
                type="button"
                onClick={() => setShowWeekHistory((v) => !v)}
                className="agenda-soft-pill min-h-[40px] ml-auto"
              >
                <History className="h-3.5 w-3.5" /> Historique ({weekHistory.length})
              </button>
            </form>

            {showWeekHistory && (
              <div className="agenda-subcard p-3 space-y-1.5 text-xs">
                <p className="font-extrabold text-[#3D1828] dark:text-pink-100">
                  Historique des semaines (sans report)
                </p>
                {weekHistory.length === 0 ? (
                  <p className="text-[#8B6B79] dark:text-pink-200/70">Aucune semaine enregistrée.</p>
                ) : (
                  weekHistory.map((wk) => (
                    <button
                      key={wk.week_start}
                      type="button"
                      onClick={() => {
                        setEditingBudget(false);
                        setSelectedWeekStart(wk.week_start);
                        setShowWeekHistory(false);
                      }}
                      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl bg-white/90 px-3 py-2 text-left hover:bg-pink-50 dark:bg-[#23121C]"
                    >
                      <span className="font-bold text-[#3D1828] dark:text-pink-50">
                        {formatShortDateFr(wk.week_start)} – {formatShortDateFr(wk.week_end)}
                      </span>
                      <span className="tabular-nums text-[11px] font-semibold text-[#6E2346] dark:text-pink-200">
                        Budget :{' '}
                        {wk.reference_budget_ar !== null
                          ? formatAriary(wk.reference_budget_ar)
                          : '—'}{' '}
                        • Dép. : {formatAriary(wk.total_spent_ar)}
                        {wk.remaining_ar !== null && (
                          <strong
                            className={
                              wk.remaining_ar < 0
                                ? ' text-rose-700 dark:text-rose-300'
                                : ' text-emerald-700 dark:text-emerald-300'
                            }
                          >
                            {' '}
                            • Reste : {formatAriary(wk.remaining_ar)}
                          </strong>
                        )}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Formulaire ajout / modification de dépense */}
          <form onSubmit={handleSubmitExpense} className="agenda-card p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
                {editingExpenseId ? 'Modifier la dépense' : 'Ajouter une dépense'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCatManager((v) => !v)}
                className="text-[11px] font-bold text-[#BE185D] underline dark:text-pink-300"
              >
                {showCatManager ? 'Fermer gestion choix' : 'Gérer les choix'}
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-bold text-[#6E2346] dark:text-pink-200">
                  Montant (Ar) *
                </span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="Ex : 5000"
                  className="min-h-[44px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 text-sm font-extrabold tabular-nums text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-bold text-[#6E2346] dark:text-pink-200">Date *</span>
                <input
                  type="date"
                  required
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                />
              </label>
            </div>

            {/* Choix rapides sous forme de boutons */}
            <div className="space-y-2 text-xs">
              <p className="font-bold text-[#6E2346] dark:text-pink-200">
                Choix de la dépense *
              </p>
              {activeCategories.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {activeCategories.map((cat) => {
                    const selected = !expNewCatName.trim() && expSelectedCatId === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setExpSelectedCatId(cat.id);
                          setExpNewCatName('');
                        }}
                        className={`min-h-[38px] rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                          selected
                            ? 'bg-gradient-to-r from-[#FF639B] to-[#DB2777] text-white shadow-sm'
                            : 'border border-pink-200/80 bg-[#FFF0F6] text-[#6E2346] hover:bg-pink-100 dark:border-pink-900 dark:bg-[#2C1623] dark:text-pink-200'
                        }`}
                      >
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={expNewCatName}
                  onChange={(e) => setExpNewCatName(e.target.value)}
                  placeholder="Ou écrire un nouveau choix (ex : Transport, Repas...)"
                  className="min-h-[42px] flex-1 min-w-[200px] rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                />
                {expNewCatName.trim() && (
                  <button
                    type="button"
                    onClick={() => void handleQuickAddCategory()}
                    className="agenda-soft-pill min-h-[42px]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Ajouter ce choix
                  </button>
                )}
              </div>
              {hiddenCategories.length > 0 && (
                <p className="text-[11px] text-[#8B6B79] dark:text-pink-200/70">
                  Astuce : si tu écris un choix masqué, il sera automatiquement réaffiché sans
                  doublon.
                </p>
              )}
            </div>

            {/* Panneau gestion des choix (renommer / masquer / réafficher) */}
            {showCatManager && (
              <div className="agenda-subcard p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-extrabold text-[#3D1828] dark:text-pink-100">
                    Mes choix ({activeCategories.length} actif(s), {hiddenCategories.length} masqué(s))
                  </p>
                  {hiddenCategories.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowHiddenCats((v) => !v)}
                      className="text-[11px] font-bold text-[#BE185D] underline dark:text-pink-300"
                    >
                      {showHiddenCats ? 'Cacher les masqués' : 'Voir les masqués'}
                    </button>
                  )}
                </div>
                {(showHiddenCats ? categories : activeCategories).length === 0 ? (
                  <p className="text-[#8B6B79] dark:text-pink-200/70">Aucun choix pour l’instant.</p>
                ) : (
                  <div className="space-y-1.5">
                    {(showHiddenCats ? categories : activeCategories).map((cat) => (
                      <div
                        key={cat.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/90 px-3 py-2 dark:bg-[#23121C]"
                      >
                        {renamingCatId === cat.id ? (
                          <div className="flex flex-1 items-center gap-1.5">
                            <input
                              type="text"
                              value={renameCatDraft}
                              onChange={(e) => setRenameCatDraft(e.target.value)}
                              className="min-h-[34px] flex-1 rounded-xl border border-pink-200 px-2.5 text-xs font-semibold dark:border-pink-900 dark:bg-[#1B0D15]"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameCategory(cat.id)}
                              className="rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white"
                            >
                              OK
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingCatId(null)}
                              className="rounded-full border border-pink-200 px-2.5 py-1 text-[11px] font-bold"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span
                              className={`font-bold ${
                                cat.is_hidden
                                  ? 'line-through text-[#8B6B79]'
                                  : 'text-[#3D1828] dark:text-pink-50'
                              }`}
                            >
                              {cat.name}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingCatId(cat.id);
                                  setRenameCatDraft(cat.name);
                                }}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[#FFE4F0] px-2.5 py-1 text-[11px] font-bold text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
                              >
                                <Edit3 className="h-3 w-3" /> Renommer
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleCategoryHidden(cat)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-pink-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#6E2346] dark:border-pink-800 dark:bg-[#1B0D15] dark:text-pink-200"
                              >
                                {cat.is_hidden ? (
                                  <>
                                    <Eye className="h-3 w-3" /> Réafficher
                                  </>
                                ) : (
                                  <>
                                    <EyeOff className="h-3 w-3" /> Masquer
                                  </>
                                )}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <label className="block space-y-1 text-xs">
              <span className="font-bold text-[#6E2346] dark:text-pink-200">
                Note (facultative)
              </span>
              <input
                type="text"
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                placeholder="Détail facultatif..."
                className="min-h-[42px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
            </label>

            <div className="flex justify-end gap-2">
              {editingExpenseId && (
                <button type="button" onClick={resetExpenseForm} className="agenda-soft-pill">
                  Annuler
                </button>
              )}
              <button type="submit" className="agenda-pill-btn">
                <Plus className="h-4 w-4" />
                {editingExpenseId ? 'Enregistrer la correction' : 'Ajouter la dépense'}
              </button>
            </div>
          </form>

          {/* Liste des dépenses de la semaine */}
          <div className="agenda-card p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
              Dépenses de la semaine ({weekSummary.expenses.length})
            </h3>
            {weekSummary.expenses.length === 0 ? (
              <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
                Aucune dépense enregistrée du {formatShortDateFr(weekSummary.week_start)} au{' '}
                {formatShortDateFr(weekSummary.week_end)}.
              </p>
            ) : (
              <div className="space-y-2">
                {weekSummary.expenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="agenda-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-extrabold text-[#3D1828] dark:text-pink-50">
                        {catNameById.get(exp.category_id) || 'Choix'} •{' '}
                        <span className="tabular-nums text-[#BE185D] dark:text-pink-300">
                          {formatAriary(exp.amount_ar)}
                        </span>
                      </p>
                      <p className="text-[11px] font-medium text-[#8B6B79] dark:text-pink-200/75 break-words">
                        {formatShortDateFr(exp.date)}
                        {exp.note ? ` — ${exp.note}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditExpense(exp)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[#FFE4F0] px-2.5 py-1 text-[11px] font-bold text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
                      >
                        <Edit3 className="h-3 w-3" /> Modifier
                      </button>
                      {confirmDeleteExpenseId === exp.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteMoneyExpense(exp.id);
                              setConfirmDeleteExpenseId(null);
                              await loadAll();
                              onStatus?.('Dépense supprimée et totaux recalculés.');
                            }}
                            className="min-h-[34px] rounded-full bg-rose-600 px-3 py-1 text-[11px] font-bold text-white"
                          >
                            Confirmer
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpenseId(null)}
                            className="min-h-[34px] rounded-full border border-pink-200 px-2.5 py-1 text-[11px] font-bold"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteExpenseId(exp.id)}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-[#9D7888] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                          title="Supprimer cette dépense"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SOUS-VUE 2 : SOLDE / ARGENT REÇU (STRICTEMENT INDÉPENDANT) */}
      {subTab === 'balance' && (
        <div className="space-y-4">
          <div className="rounded-[24px] bg-gradient-to-br from-emerald-600 via-emerald-700 to-teal-800 p-5 text-white shadow-lg space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-100">
              Solde total (Argent reçu)
            </p>
            <p className="text-3xl font-extrabold tabular-nums tracking-tight">
              {formatAriary(totalBalance)}
            </p>
            <p className="text-[11px] font-medium text-emerald-100">
              Totalement indépendant du budget hebdomadaire et des dépenses.
            </p>
          </div>

          <form onSubmit={handleSubmitIncome} className="agenda-card p-4 sm:p-5 space-y-3.5">
            <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
              {editingIncomeId ? 'Modifier l’entrée d’argent' : 'Ajouter de l’argent reçu'}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-bold text-[#6E2346] dark:text-pink-200">
                  Montant reçu (Ar) *
                </span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={incAmount}
                  onChange={(e) => setIncAmount(e.target.value)}
                  placeholder="Ex : 200000"
                  className="min-h-[44px] w-full rounded-2xl border border-emerald-200 bg-emerald-50/50 px-3.5 text-sm font-extrabold tabular-nums text-[#14532D] dark:border-emerald-900 dark:bg-[#0F241B] dark:text-emerald-100"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-bold text-[#6E2346] dark:text-pink-200">Date *</span>
                <input
                  type="date"
                  required
                  value={incDate}
                  onChange={(e) => setIncDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-bold text-[#6E2346] dark:text-pink-200">Description *</span>
              <input
                type="text"
                required
                value={incDescription}
                onChange={(e) => setIncDescription(e.target.value)}
                placeholder="Ex : Salaire, vente, remboursement, cadeau..."
                className="min-h-[42px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
            </label>
            <div className="flex justify-end gap-2">
              {editingIncomeId && (
                <button type="button" onClick={resetIncomeForm} className="agenda-soft-pill">
                  Annuler
                </button>
              )}
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700"
              >
                <Plus className="h-4 w-4" />
                {editingIncomeId ? 'Enregistrer la correction' : 'Ajouter au solde'}
              </button>
            </div>
          </form>

          <div className="agenda-card p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
              Historique de l’argent reçu ({income.length})
            </h3>
            {income.length === 0 ? (
              <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
                Aucune entrée d’argent enregistrée pour le moment.
              </p>
            ) : (
              <div className="space-y-2">
                {income.map((inc) => (
                  <div
                    key={inc.id}
                    className="agenda-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-extrabold text-emerald-800 dark:text-emerald-200 tabular-nums">
                        +{formatAriary(inc.amount_ar)}
                      </p>
                      <p className="text-[11px] font-semibold text-[#4A192C] dark:text-pink-100 break-words">
                        {inc.description} • {formatShortDateFr(inc.date)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditIncome(inc)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                      >
                        <Edit3 className="h-3 w-3" /> Modifier
                      </button>
                      {confirmDeleteIncomeId === inc.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteMoneyIncome(inc.id);
                              setConfirmDeleteIncomeId(null);
                              await loadAll();
                              onStatus?.('Entrée d’argent supprimée et solde recalculé.');
                            }}
                            className="min-h-[34px] rounded-full bg-rose-600 px-3 py-1 text-[11px] font-bold text-white"
                          >
                            Confirmer
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteIncomeId(null)}
                            className="min-h-[34px] rounded-full border border-pink-200 px-2.5 py-1 text-[11px] font-bold"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteIncomeId(inc.id)}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-[#9D7888] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                          title="Supprimer cette entrée"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SOUS-VUE 3 : BILAN MENSUEL */}
      {subTab === 'report' && (
        <div className="space-y-4">
          <div className="agenda-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedMonthKey(shiftMonthKey(selectedMonthKey, -1))}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                  aria-label="Mois précédent"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 text-sm font-extrabold text-[#3D1828] dark:text-pink-50">
                  {formatMonthLabelFr(selectedMonthKey)}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMonthKey(shiftMonthKey(selectedMonthKey, 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                  aria-label="Mois suivant"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <span className="text-[11px] font-semibold text-[#8B6B79] dark:text-pink-200/75">
                Chaque dépense est comptée dans le mois de sa date.
              </span>
            </div>

            {/* Total dépensé & comparaison mois précédent */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="agenda-subcard p-4 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8B6B79] dark:text-pink-200/75">
                  Total dépensé ({formatMonthLabelFr(selectedMonthKey)})
                </p>
                <p className="text-2xl font-extrabold tabular-nums text-[#BE185D] dark:text-pink-300">
                  {formatAriary(monthlyReport.total_spent_ar)}
                </p>
                <p className="text-[11px] text-[#6E2346] dark:text-pink-200/80">
                  {monthlyReport.expenses.length} dépense(s)
                </p>
              </div>

              <div className="agenda-subcard p-4 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8B6B79] dark:text-pink-200/75">
                  vs {formatMonthLabelFr(getPreviousMonthKey(selectedMonthKey))}
                </p>
                <p className="flex items-center gap-1.5 text-lg font-extrabold tabular-nums text-[#3D1828] dark:text-pink-50">
                  {monthlyReport.diff_vs_previous_ar > 0 ? (
                    <ArrowUpRight className="h-5 w-5 text-rose-600" />
                  ) : monthlyReport.diff_vs_previous_ar < 0 ? (
                    <ArrowDownRight className="h-5 w-5 text-emerald-600" />
                  ) : null}
                  {monthlyReport.diff_vs_previous_ar > 0 ? '+' : ''}
                  {formatAriary(monthlyReport.diff_vs_previous_ar)}
                  {monthlyReport.diff_vs_previous_percent !== null && (
                    <span className="text-xs font-bold text-[#8B6B79] dark:text-pink-200/75">
                      ({monthlyReport.diff_vs_previous_percent > 0 ? '+' : ''}
                      {monthlyReport.diff_vs_previous_percent} %)
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-[#6E2346] dark:text-pink-200/80">
                  Mois précédent : {formatAriary(monthlyReport.previous_total_spent_ar)}
                </p>
              </div>
            </div>

            {/* Argent reçu & solde affichés à part (jamais soustraits) */}
            <div className="grid gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/75 p-4 sm:grid-cols-2 dark:border-emerald-800/50 dark:bg-emerald-950/35">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-200">
                  Argent reçu ce mois (à part)
                </p>
                <p className="mt-0.5 text-lg font-extrabold tabular-nums text-emerald-900 dark:text-emerald-100">
                  +{formatAriary(monthlyReport.income_received_month_ar)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-200">
                  Solde total (non soustrait aux dépenses)
                </p>
                <p className="mt-0.5 text-lg font-extrabold tabular-nums text-emerald-900 dark:text-emerald-100">
                  {formatAriary(monthlyReport.total_balance_ar)}
                </p>
              </div>
            </div>
          </div>

          {/* Graphique & total par choix */}
          <div className="agenda-card p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
              Dépenses par choix
            </h3>
            {monthlyReport.by_category.length === 0 ? (
              <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
                Aucune dépense sur ce mois.
              </p>
            ) : (
              <div className="space-y-2.5">
                {monthlyReport.by_category.map((row) => {
                  const barPct = Math.max(4, Math.round((row.total_ar / maxCategoryAr) * 100));
                  return (
                    <div key={row.category_id} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#3D1828] dark:text-pink-50 truncate">
                          {row.name}{' '}
                          <span className="text-[11px] font-medium text-[#8B6B79] dark:text-pink-200/70">
                            ({row.count})
                          </span>
                        </span>
                        <span className="shrink-0 font-extrabold tabular-nums text-[#BE185D] dark:text-pink-300">
                          {formatAriary(row.total_ar)}{' '}
                          <span className="text-[11px] font-semibold text-[#8B6B79] dark:text-pink-200/70">
                            ({row.share_percent} %)
                          </span>
                        </span>
                      </div>
                      <svg className="h-3 w-full overflow-hidden rounded-full" role="img" aria-label={`${row.name}: ${row.share_percent}%`}>
                        <rect width="100%" height="12" rx="6" className="fill-pink-100 dark:fill-pink-950/70" />
                        <rect
                          width={`${barPct}%`}
                          height="12"
                          rx="6"
                          className="fill-[#DB2777] dark:fill-[#F472B6]"
                        />
                      </svg>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Total par semaine (avec indication si semaine à cheval) */}
          <div className="agenda-card p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
              Total par semaine (dépenses datées dans {formatMonthLabelFr(selectedMonthKey)})
            </h3>
            {monthlyReport.by_week.length === 0 ? (
              <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
                Aucune semaine avec dépense sur ce mois.
              </p>
            ) : (
              <div className="space-y-2">
                {monthlyReport.by_week.map((wk) => (
                  <div
                    key={wk.week_start}
                    className="agenda-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#3D1828] dark:text-pink-50">
                        Lun. {formatShortDateFr(wk.week_start)} – Dim.{' '}
                        {formatShortDateFr(wk.week_end)}
                      </p>
                      {wk.crosses_month_boundary && (
                        <p className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                          Semaine à cheval sur 2 mois : seules les dépenses datées en{' '}
                          {formatMonthLabelFr(selectedMonthKey)} sont comptées ici.
                        </p>
                      )}
                    </div>
                    <span className="font-extrabold tabular-nums text-[#BE185D] dark:text-pink-300">
                      {formatAriary(wk.total_ar)} ({wk.count})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Liste détaillée des dépenses du mois */}
          <div className="agenda-card p-4 sm:p-5 space-y-2.5">
            <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
              Liste des dépenses ({monthlyReport.expenses.length})
            </h3>
            {monthlyReport.expenses.length === 0 ? (
              <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
                Aucune dépense sur ce mois.
              </p>
            ) : (
              <div className="space-y-1.5">
                {monthlyReport.expenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FFF8FB] px-3 py-2 text-xs dark:bg-[#23121C]"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-[#3D1828] dark:text-pink-50">
                        {formatShortDateFr(exp.date)} — {catNameById.get(exp.category_id) || 'Choix'}
                      </span>
                      {exp.note && (
                        <span className="text-[#8B6B79] dark:text-pink-200/75"> ({exp.note})</span>
                      )}
                    </div>
                    <span className="font-extrabold tabular-nums text-[#BE185D] dark:text-pink-300">
                      {formatAriary(exp.amount_ar)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
