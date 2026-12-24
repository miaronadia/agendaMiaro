// @vitest-environment node
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import { saveAgendaPage } from '../services/agendaStore';
import { getAgendaDB, resetAgendaDBCache } from '../services/db';
import { createEvent } from '../services/eventStore';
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
import {
  confirmFullZipBackupImport,
  exportFullZipBackup,
  previewFullZipBackupImport,
} from '../services/zipBackupService';
import type { AgendaDayData } from '../types/agenda';

async function clearDb() {
  await resetAgendaDBCache();
  await new Promise<void>((res) => {
    const req = indexedDB.deleteDatabase('agenda_miaro_offline_db');
    req.onsuccess = () => res();
    req.onerror = () => res();
    req.onblocked = () => res();
  });
}

describe('Module indépendant « Mon argent » (Ar)', () => {
  beforeEach(async () => {
    await clearDb();
  });

  it('gère le budget hebdomadaire (propose le précédent sans bloquer les dépenses, sans report du reste)', async () => {
    expect(formatAriary(125000)).toBe('125 000 Ar');
    expect(formatAriary(-5000)).toBe('-5 000 Ar');

    // Semaine 1 : 2026-12-07 (lundi) au 2026-12-13 (dimanche)
    await setWeeklyBudget('2026-12-07', 100_000);
    await addMoneyExpense({
      amount_ar: 30_000,
      date: '2026-12-08',
      category_name: 'Repas',
    });

    const w1 = computeWeeklyMoneySummary(
      '2026-12-07',
      await listMoneyBudgets(),
      await listMoneyExpenses(),
    );
    expect(w1.confirmed_budget_ar).toBe(100_000);
    expect(w1.total_spent_ar).toBe(30_000);
    expect(w1.remaining_ar).toBe(70_000);
    expect(w1.overspent_ar).toBe(0);

    // Semaine 2 : 2026-12-14 -> aucun budget confirmé, propose 100 000 (sans reporter les 70 000 restants)
    // ET ne bloque PAS l'ajout d'une dépense !
    const depW2 = await addMoneyExpense({
      amount_ar: 120_000,
      date: '2026-12-15',
      category_name: 'Transport',
    });
    expect(depW2.expense.amount_ar).toBe(120_000);

    const w2 = computeWeeklyMoneySummary(
      '2026-12-14',
      await listMoneyBudgets(),
      await listMoneyExpenses(),
    );
    expect(w2.is_budget_confirmed).toBe(false);
    expect(w2.confirmed_budget_ar).toBeNull();
    expect(w2.suggested_budget_ar).toBe(100_000);
    expect(w2.suggested_from_week).toBe('2026-12-07');
    expect(w2.total_spent_ar).toBe(120_000);
    expect(w2.remaining_ar).toBe(-20_000);
    expect(w2.overspent_ar).toBe(20_000);

    // Historique des semaines conservé
    const history = listWeeklyHistorySummaries(
      await listMoneyBudgets(),
      await listMoneyExpenses(),
    );
    expect(history.map((h) => h.week_start)).toEqual(['2026-12-14', '2026-12-07']);
  });

  it('réutilise, renomme, masque et réaffiche un choix masqué sans doublon', async () => {
    const first = await ensureMoneyCategory('Épicerie');
    expect(first.created).toBe(true);

    // Même nom (sans accent / casse différente) -> pas de doublon
    const same = await ensureMoneyCategory('epicerie');
    expect(same.created).toBe(false);
    expect(same.category.id).toBe(first.category.id);

    // Masquer le choix
    await setMoneyCategoryHidden(first.category.id, true);
    expect(await listMoneyCategories()).toHaveLength(0);
    expect(await listMoneyCategories({ includeHidden: true })).toHaveLength(1);

    // Taper à nouveau un choix masqué le réaffiche automatiquement sans créer de doublon
    const exp = await addMoneyExpense({
      amount_ar: 8_000,
      date: '2026-12-24',
      category_name: 'EPICERIE',
    });
    expect(exp.categoryCreated).toBe(false);
    expect(exp.categoryUnhidden).toBe(true);
    expect(exp.category.id).toBe(first.category.id);
    expect(await listMoneyCategories()).toHaveLength(1);
    expect((await listMoneyCategories())[0].is_hidden).toBe(0);

    // Renommer un choix conserve le lien avec les dépenses
    await renameMoneyCategory(first.category.id, 'Courses');
    const report = computeMonthlyMoneyReport(
      '2026-12',
      await listMoneyCategories({ includeHidden: true }),
      await listMoneyExpenses(),
      await listMoneyIncome(),
    );
    expect(report.by_category[0].name).toBe('Courses');
  });

  it('garantit l’indépendance totale entre budget/dépenses et solde (argent reçu) + recalcul sur corrections', async () => {
    await setWeeklyBudget('2026-12-21', 50_000);
    const inc1 = await addMoneyIncome({
      amount_ar: 200_000,
      date: '2026-12-20',
      description: 'Salaire',
    });
    expect(computeTotalBalance(await listMoneyIncome())).toBe(200_000);

    // Ajouter, modifier, supprimer des dépenses ne change JAMAIS le solde
    const { expense: e1 } = await addMoneyExpense({
      amount_ar: 40_000,
      date: '2026-12-22',
      category_name: 'Repas',
    });
    expect(computeTotalBalance(await listMoneyIncome())).toBe(200_000);

    await updateMoneyExpense(e1.id, { amount_ar: 65_000 });
    expect(computeTotalBalance(await listMoneyIncome())).toBe(200_000);
    const wAfterEdit = computeWeeklyMoneySummary(
      '2026-12-21',
      await listMoneyBudgets(),
      await listMoneyExpenses(),
    );
    expect(wAfterEdit.total_spent_ar).toBe(65_000);
    expect(wAfterEdit.remaining_ar).toBe(-15_000);
    expect(wAfterEdit.overspent_ar).toBe(15_000);

    // Ajouter / modifier / supprimer de l'argent reçu ne change JAMAIS budget ni dépenses
    const inc2 = await addMoneyIncome({
      amount_ar: 50_000,
      date: '2026-12-24',
      description: 'Vente',
    });
    expect(computeTotalBalance(await listMoneyIncome())).toBe(250_000);
    await updateMoneyIncome(inc2.id, { amount_ar: 75_000 });
    expect(computeTotalBalance(await listMoneyIncome())).toBe(275_000);
    await deleteMoneyIncome(inc1.id);
    expect(computeTotalBalance(await listMoneyIncome())).toBe(75_000);

    const wUnchanged = computeWeeklyMoneySummary(
      '2026-12-21',
      await listMoneyBudgets(),
      await listMoneyExpenses(),
    );
    expect(wUnchanged.confirmed_budget_ar).toBe(50_000);
    expect(wUnchanged.total_spent_ar).toBe(65_000);

    // Suppression d'une dépense recalcule le reste sans toucher au solde
    await deleteMoneyExpense(e1.id);
    const wAfterDel = computeWeeklyMoneySummary(
      '2026-12-21',
      await listMoneyBudgets(),
      await listMoneyExpenses(),
    );
    expect(wAfterDel.total_spent_ar).toBe(0);
    expect(wAfterDel.remaining_ar).toBe(50_000);
    expect(computeTotalBalance(await listMoneyIncome())).toBe(75_000);
  });

  it('attribue chaque dépense d’une semaine à cheval sur deux mois au mois de sa date réelle', async () => {
    // Semaine du lundi 2026-11-30 au dimanche 2026-12-06
    await addMoneyExpense({
      amount_ar: 10_000,
      date: '2026-11-30',
      category_name: 'Bus',
    });
    await addMoneyExpense({
      amount_ar: 25_000,
      date: '2026-12-02',
      category_name: 'Bus',
    });
    await addMoneyExpense({
      amount_ar: 15_000,
      date: '2026-12-03',
      category_name: 'Déjeuner',
    });
    await addMoneyIncome({
      amount_ar: 100_000,
      date: '2026-12-01',
      description: 'Reçu décembre',
    });

    const cats = await listMoneyCategories({ includeHidden: true });
    const exps = await listMoneyExpenses();
    const incs = await listMoneyIncome();

    const nov = computeMonthlyMoneyReport('2026-11', cats, exps, incs);
    expect(nov.total_spent_ar).toBe(10_000);
    expect(nov.by_week).toHaveLength(1);
    expect(nov.by_week[0].crosses_month_boundary).toBe(true);
    expect(nov.by_week[0].total_ar).toBe(10_000);

    const dec = computeMonthlyMoneyReport('2026-12', cats, exps, incs);
    expect(dec.total_spent_ar).toBe(40_000);
    expect(dec.previous_total_spent_ar).toBe(10_000);
    expect(dec.diff_vs_previous_ar).toBe(30_000);
    expect(dec.diff_vs_previous_percent).toBe(300);
    expect(dec.by_week[0].crosses_month_boundary).toBe(true);
    expect(dec.by_week[0].total_ar).toBe(40_000);
    expect(dec.by_category.map((c) => [c.name, c.total_ar])).toEqual([
      ['Bus', 25_000],
      ['Déjeuner', 15_000],
    ]);
    // Argent reçu et solde séparés des dépenses (jamais soustraits)
    expect(dec.income_received_month_ar).toBe(100_000);
    expect(dec.total_balance_ar).toBe(100_000);

    // Signalement de fin de mois
    expect(isEndOfMonthNotice('2026-12-28').isEnd).toBe(false);
    expect(isEndOfMonthNotice('2026-12-29').isEnd).toBe(true);
    expect(isEndOfMonthNotice('2026-12-31').daysLeft).toBe(0);
  });

  it('met à niveau une base IndexedDB existante v4 → v5 sans aucune perte de données', async () => {
    // Créer une vraie base en version 4 avec des données existantes
    const dbV4 = await openDB('agenda_miaro_offline_db', 4, {
      upgrade(db) {
        db.createObjectStore('settings', { keyPath: 'id' });
        const pages = db.createObjectStore('pages', { keyPath: 'id' });
        pages.createIndex('by-type', 'page_type');
        pages.createIndex('by-archived', 'is_archived');
        const vers = db.createObjectStore('versions', { keyPath: 'uid' });
        vers.createIndex('by-page', 'page_id');
        const rems = db.createObjectStore('reminders', { keyPath: 'uid' });
        rems.createIndex('by-archived', 'is_archived');
        const revs = db.createObjectStore('weekly_reviews', { keyPath: 'uid' });
        revs.createIndex('by-week', 'week_start');
        const sounds = db.createObjectStore('sounds', { keyPath: 'id' });
        sounds.createIndex('by-archived', 'is_archived');
        const stories = db.createObjectStore('stories', { keyPath: 'id' });
        stories.createIndex('by-date', 'date');
        stories.createIndex('by-archived', 'is_archived');
        const feats = db.createObjectStore('custom_features', { keyPath: 'id' });
        feats.createIndex('by-archived', 'is_archived');
        const entries = db.createObjectStore('custom_feature_entries', { keyPath: 'id' });
        entries.createIndex('by-feature', 'feature_id');
        entries.createIndex('by-date', 'date');
        entries.createIndex('by-archived', 'is_archived');
        const events = db.createObjectStore('events', { keyPath: 'id' });
        events.createIndex('by-date', 'date');
        events.createIndex('by-archived', 'is_archived');
      },
    });
    await dbV4.put('pages', {
      id: 'day:2026-12-24',
      page_type: 'day',
      page_key: '2026-12-24',
      data: {
        date: '2026-12-24',
        priorities: ['Préserver v4', '', ''],
        hours: {},
        tasks: [],
        journal: 'Note existante en v4',
      },
      version: 1,
      is_archived: 0,
      archived_at: null,
      created_at: '2026-12-24T08:00:00.000Z',
      updated_at: '2026-12-24T08:00:00.000Z',
    });
    await dbV4.put('events', {
      id: 'evt_v4',
      title: 'Événement v4',
      keywords: ['test'],
      date: '2026-12-24',
      time: '',
      description: 'Doit survivre à v5',
      type: 'note',
      images: [],
      tables: [],
      is_completed: 0,
      last_triggered_at: null,
      is_archived: 0,
      archived_at: null,
      created_at: '2026-12-24T08:00:00.000Z',
      updated_at: '2026-12-24T08:00:00.000Z',
    });
    dbV4.close();

    // Ouvrir avec getAgendaDB() -> déclenche la migration v4 -> v5
    await resetAgendaDBCache();
    const dbV5 = await getAgendaDB();
    expect(dbV5.version).toBe(5);
    expect(dbV5.objectStoreNames.contains('money_budgets')).toBe(true);
    expect(dbV5.objectStoreNames.contains('money_categories')).toBe(true);
    expect(dbV5.objectStoreNames.contains('money_expenses')).toBe(true);
    expect(dbV5.objectStoreNames.contains('money_income')).toBe(true);

    // Anciennes données 100 % intactes
    const keptPage = await dbV5.get('pages', 'day:2026-12-24');
    expect(keptPage?.data).toBeTruthy();
    expect((keptPage?.data as AgendaDayData).journal).toBe('Note existante en v4');
    const keptEvent = await dbV5.get('events', 'evt_v4');
    expect(keptEvent?.title).toBe('Événement v4');

    // Nouvelles données enregistrables immédiatement
    await setWeeklyBudget('2026-12-21', 80_000);
    expect((await listMoneyBudgets())[0].amount_ar).toBe(80_000);
  });

  it('inclut Mon argent dans la sauvegarde ZIP chiffrée, restaure sans doublon et accepte les anciennes sauvegardes sans money_*', async () => {
    await saveAgendaPage<AgendaDayData>('day', '2026-12-24', {
      date: '2026-12-24',
      priorities: ['Test backup'],
      hours: {},
      tasks: [],
    });
    await createEvent({ title: 'Evt backup', date: '2026-12-24', type: 'note' });
    await setWeeklyBudget('2026-12-21', 90_000);
    const exp = await addMoneyExpense({
      amount_ar: 22_500,
      date: '2026-12-24',
      category_name: 'Transport',
      note: 'Taxi-be',
    });
    await setMoneyCategoryHidden(exp.category.id, true);
    await addMoneyIncome({
      amount_ar: 150_000,
      date: '2026-12-23',
      description: 'Salaire',
    });

    const encZip = await exportFullZipBackup(undefined, { password: 'Argent#2026' });
    expect(encZip.encrypted).toBe(true);
    expect(encZip.money_budgets_count).toBe(1);
    expect(encZip.money_categories_count).toBe(1);
    expect(encZip.money_expenses_count).toBe(1);
    expect(encZip.money_income_count).toBe(1);

    await clearDb();

    const preview = await previewFullZipBackupImport(encZip.blob, { password: 'Argent#2026' });
    expect(preview.money_budgets_new).toBe(1);
    expect(preview.money_categories_new).toBe(1);
    expect(preview.money_expenses_new).toBe(1);
    expect(preview.money_income_new).toBe(1);

    const res = await confirmFullZipBackupImport(preview);
    expect(res.merged_money_budgets).toBe(1);
    expect(res.merged_money_categories).toBe(1);
    expect(res.merged_money_expenses).toBe(1);
    expect(res.merged_money_income).toBe(1);

    expect((await listMoneyBudgets())[0].amount_ar).toBe(90_000);
    expect((await listMoneyCategories({ includeHidden: true }))[0].is_hidden).toBe(1);
    expect((await listMoneyExpenses())[0].note).toBe('Taxi-be');
    expect(computeTotalBalance(await listMoneyIncome())).toBe(150_000);

    // Deuxième import = 0 doublon
    const previewAgain = await previewFullZipBackupImport(encZip.blob, { password: 'Argent#2026' });
    expect(previewAgain.money_budgets_new).toBe(0);
    expect(previewAgain.money_categories_new).toBe(0);
    expect(previewAgain.money_expenses_new).toBe(0);
    expect(previewAgain.money_income_new).toBe(0);

    // Ancienne sauvegarde ZIP sans champs money_* reste importable
    const oldPreview = {
      ...preview,
      manifest: {
        ...preview.manifest,
        money_budgets: undefined,
        money_categories: undefined,
        money_expenses: undefined,
        money_income: undefined,
      },
    };
    await clearDb();
    const oldRes = await confirmFullZipBackupImport(oldPreview);
    expect(oldRes.merged_pages).toBe(1);
    expect(oldRes.merged_money_expenses).toBe(0);
    expect(await listMoneyExpenses()).toHaveLength(0);
  });
});
