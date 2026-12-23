import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFFont, type PDFPage, rgb } from 'pdf-lib';
import type {
  AgendaDayData,
  AgendaMonthEvalData,
  AgendaQuarterEvalData,
  AgendaWeekData,
} from '../types/agenda';
import {
  addDaysIso,
  defaultPageData,
  getAgendaPage,
  getAgendaSettings,
  getAnnualCalendar,
  HOURS_07_21,
  MONTH_NAMES_FR,
  normalizePageKey,
  WEEKDAY_NAMES_FR,
} from './agendaStore';
import { getAgendaDB } from './db';

const CREAM_BG = rgb(0.992, 0.973, 0.961); // #FDF8F5
const ROSE_DARK = rgb(0.616, 0.09, 0.302); // #9D174D
const ROSE_MAIN = rgb(0.859, 0.153, 0.467); // #DB2777
const ROSE_LIGHT = rgb(0.988, 0.906, 0.953); // #FCE7F3
const ROSE_SOFT = rgb(1.0, 0.945, 0.949); // #FFF1F2
const ROSE_LINE = rgb(0.976, 0.659, 0.831); // #F9A8D4
const ROSE_FAINT = rgb(0.984, 0.812, 0.91); // #FBCFE8
const TEXT_DARK = rgb(0.118, 0.161, 0.231); // #1E293B
const TEXT_MUTED = rgb(0.392, 0.455, 0.545); // #64748B
const WHITE = rgb(1, 1, 1);

const A4_W = 595.28;
const A4_H = 841.89;

async function loadDefaultFonts(): Promise<{ regular: Uint8Array; bold: Uint8Array }> {
  const [regResp, boldResp] = await Promise.all([
    fetch(`${import.meta.env.BASE_URL}fonts/DejaVuSans.ttf`),
    fetch(`${import.meta.env.BASE_URL}fonts/DejaVuSans-Bold.ttf`),
  ]);
  if (!regResp.ok || !boldResp.ok) {
    throw new Error('Polices DejaVuSans introuvables pour le PDF.');
  }
  return {
    regular: new Uint8Array(await regResp.arrayBuffer()),
    bold: new Uint8Array(await boldResp.arrayBuffer()),
  };
}

function formatDateFr(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export interface ExportPdfOptions {
  scope: 'year' | 'month' | 'week' | 'day';
  year: number;
  month?: number;
  weekStart?: string;
  dayDate?: string;
  blank?: boolean;
  fontBytes?: { regular: Uint8Array; bold: Uint8Array };
}

export async function generateAgendaPdfBytes(opts: ExportPdfOptions): Promise<Uint8Array> {
  const { scope, year, month = 1, blank = false } = opts;
  const settings = await getAgendaSettings();
  const owner = settings.owner_name || '';

  const fonts = opts.fontBytes || (await loadDefaultFonts());
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle(`Mon Agenda ${year}`);

  const fontReg: PDFFont = await pdfDoc.embedFont(fonts.regular, { subset: false });
  const fontBold: PDFFont = await pdfDoc.embedFont(fonts.bold, { subset: false });

  const drawHeader = (page: PDFPage, subtitle: string) => {
    page.drawRectangle({ x: 0, y: 0, width: A4_W, height: A4_H, color: CREAM_BG });
    page.drawRectangle({
      x: 32,
      y: A4_H - 86,
      width: A4_W - 64,
      height: 56,
      color: ROSE_LIGHT,
      borderColor: ROSE_LINE,
      borderWidth: 1,
    });
    page.drawText(`Mon Agenda ${year}`, {
      x: 46,
      y: A4_H - 54,
      size: 16,
      font: fontBold,
      color: ROSE_DARK,
    });
    page.drawText(subtitle, {
      x: 46,
      y: A4_H - 72,
      size: 10,
      font: fontReg,
      color: ROSE_MAIN,
    });
    const nomText = owner ? `Nom : ${owner}` : 'Nom : ______________________';
    const nomW = fontReg.widthOfTextAtSize(nomText, 9.5);
    page.drawText(nomText, {
      x: A4_W - 46 - nomW,
      y: A4_H - 56,
      size: 9.5,
      font: fontReg,
      color: TEXT_DARK,
    });
  };

  const drawAnnualPage = async () => {
    const page = pdfDoc.addPage([A4_W, A4_H]);
    drawHeader(page, `Calendrier Annuel ${year} (Lundi – Dimanche)`);
    const cal = await getAnnualCalendar(year);

    const cols = 3;
    const marginX = 34;
    const topY = A4_H - 102;
    const gapX = 10;
    const gapY = 10;
    const cellW = (A4_W - 2 * marginX - gapX * 2) / cols;
    const cellH = 165;
    const dayHeaders = ['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'];

    cal.months.forEach((mInfo, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const bx = marginX + col * (cellW + gapX);
      const by = topY - row * (cellH + gapY) - cellH;

      page.drawRectangle({
        x: bx,
        y: by,
        width: cellW,
        height: cellH,
        color: WHITE,
        borderColor: ROSE_LINE,
        borderWidth: 0.8,
      });
      page.drawRectangle({
        x: bx,
        y: by + cellH - 20,
        width: cellW,
        height: 20,
        color: ROSE_LIGHT,
      });
      const mW = fontBold.widthOfTextAtSize(mInfo.name, 9.5);
      page.drawText(mInfo.name, {
        x: bx + (cellW - mW) / 2,
        y: by + cellH - 14,
        size: 9.5,
        font: fontBold,
        color: ROSE_DARK,
      });

      const colStep = (cellW - 10) / 7;
      const hy = by + cellH - 33;
      dayHeaders.forEach((dh, dIdx) => {
        const dw = fontBold.widthOfTextAtSize(dh, 7.5);
        page.drawText(dh, {
          x: bx + 5 + colStep * (dIdx + 0.5) - dw / 2,
          y: hy,
          size: 7.5,
          font: fontBold,
          color: dIdx >= 5 ? ROSE_MAIN : TEXT_MUTED,
        });
      });

      mInfo.weeks.slice(0, 6).forEach((wk, wIdx) => {
        const wy = hy - 16 - wIdx * 17;
        wk.forEach((cell, dIdx) => {
          if (!cell.in_month) return;
          const f = cell.is_weekend ? fontBold : fontReg;
          const label = String(cell.day);
          const lw = f.widthOfTextAtSize(label, 8);
          page.drawText(label, {
            x: bx + 5 + colStep * (dIdx + 0.5) - lw / 2,
            y: wy,
            size: 8,
            font: f,
            color: cell.is_weekend ? ROSE_MAIN : TEXT_DARK,
          });
        });
      });
    });
  };

  const drawWeekPage = async (mondayIso: string) => {
    const page = pdfDoc.addPage([A4_W, A4_H]);
    const sundayIso = addDaysIso(mondayIso, 6);
    drawHeader(page, `Semaine du ${formatDateFr(mondayIso)} au ${formatDateFr(sundayIso)}`);

    const wData: AgendaWeekData = blank
      ? (defaultPageData('week', mondayIso) as AgendaWeekData)
      : (await getAgendaPage<AgendaWeekData>('week', mondayIso)).data;

    const topY = A4_H - 102;
    const boxH = 92;
    const gap = 8;

    for (let i = 0; i < 7; i++) {
      const dCur = addDaysIso(mondayIso, i);
      const y = topY - i * (boxH + gap) - boxH;
      const isWknd = i >= 5;

      page.drawRectangle({
        x: 34,
        y,
        width: A4_W - 68,
        height: boxH,
        color: WHITE,
        borderColor: isWknd ? ROSE_MAIN : ROSE_LINE,
        borderWidth: isWknd ? 1 : 0.7,
      });
      page.drawRectangle({
        x: 34,
        y: y + boxH - 20,
        width: A4_W - 68,
        height: 20,
        color: isWknd ? ROSE_LIGHT : ROSE_SOFT,
      });
      page.drawText(`${WEEKDAY_NAMES_FR[i]} ${formatDateFr(dCur)}`, {
        x: 42,
        y: y + boxH - 14,
        size: 9.5,
        font: fontBold,
        color: isWknd ? ROSE_DARK : TEXT_DARK,
      });

      if (!blank) {
        const txt = wData.days[String(i)] || '';
        txt
          .split(/\r?\n/)
          .slice(0, 4)
          .forEach((line, li) => {
            page.drawText(line.slice(0, 95), {
              x: 42,
              y: y + boxH - 34 - li * 13,
              size: 8.5,
              font: fontReg,
              color: TEXT_DARK,
            });
          });
      }
    }
  };

  const drawDayPage = async (dIso: string) => {
    const page = pdfDoc.addPage([A4_W, A4_H]);
    const [y, m, d] = dIso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const wdName = WEEKDAY_NAMES_FR[(dt.getUTCDay() + 6) % 7];
    drawHeader(page, `Planning Quotidien — ${wdName} ${formatDateFr(dIso)}`);

    const dData: AgendaDayData = blank
      ? (defaultPageData('day', dIso) as AgendaDayData)
      : (await getAgendaPage<AgendaDayData>('day', dIso)).data;

    // Colonne gauche : 3 priorités + 5 tâches
    const leftX = 34;
    const leftW = 210;
    const yPrioTop = A4_H - 105;
    page.drawRectangle({
      x: leftX,
      y: yPrioTop - 165,
      width: leftW,
      height: 165,
      color: WHITE,
      borderColor: ROSE_LINE,
      borderWidth: 0.8,
    });
    page.drawText('Top 3 Priorités', {
      x: leftX + 10,
      y: yPrioTop - 18,
      size: 10,
      font: fontBold,
      color: ROSE_DARK,
    });
    for (let i = 0; i < 3; i++) {
      const py = yPrioTop - 45 - i * 40;
      page.drawText(`${i + 1}.`, {
        x: leftX + 10,
        y: py,
        size: 10,
        font: fontBold,
        color: ROSE_MAIN,
      });
      page.drawLine({
        start: { x: leftX + 26, y: py - 3 },
        end: { x: leftX + leftW - 10, y: py - 3 },
        color: ROSE_LINE,
        thickness: 0.6,
      });
      if (!blank && dData.priorities[i]) {
        page.drawText(dData.priorities[i].slice(0, 34), {
          x: leftX + 28,
          y: py,
          size: 8.5,
          font: fontReg,
          color: TEXT_DARK,
        });
      }
    }

    const yTaskTop = yPrioTop - 180;
    page.drawRectangle({
      x: leftX,
      y: yTaskTop - 220,
      width: leftW,
      height: 220,
      color: WHITE,
      borderColor: ROSE_LINE,
      borderWidth: 0.8,
    });
    page.drawText('Tâches du jour (5)', {
      x: leftX + 10,
      y: yTaskTop - 18,
      size: 10,
      font: fontBold,
      color: ROSE_DARK,
    });
    for (let i = 0; i < 5; i++) {
      const ty = yTaskTop - 46 - i * 36;
      const task = dData.tasks[i];
      page.drawRectangle({
        x: leftX + 10,
        y: ty - 2,
        width: 10,
        height: 10,
        borderColor: ROSE_MAIN,
        borderWidth: 0.8,
      });
      if (!blank && task?.done) {
        page.drawText('X', {
          x: leftX + 12,
          y: ty,
          size: 8.5,
          font: fontBold,
          color: ROSE_MAIN,
        });
      }
      page.drawLine({
        start: { x: leftX + 26, y: ty - 2 },
        end: { x: leftX + leftW - 10, y: ty - 2 },
        color: ROSE_LINE,
        thickness: 0.6,
      });
      if (!blank && task?.text) {
        page.drawText(task.text.slice(0, 32), {
          x: leftX + 28,
          y: ty,
          size: 8.5,
          font: fontReg,
          color: TEXT_DARK,
        });
      }
    }

    // Colonne droite : créneaux 07h-21h
    const rightX = leftX + leftW + 14;
    const rightW = A4_W - 34 - rightX;
    const yHrTop = A4_H - 105;
    const hrH = 685;
    page.drawRectangle({
      x: rightX,
      y: yHrTop - hrH,
      width: rightW,
      height: hrH,
      color: WHITE,
      borderColor: ROSE_LINE,
      borderWidth: 0.8,
    });
    page.drawText('Créneaux horaires (07h – 21h)', {
      x: rightX + 10,
      y: yHrTop - 18,
      size: 10,
      font: fontBold,
      color: ROSE_DARK,
    });

    const rowStep = (hrH - 32) / HOURS_07_21.length;
    HOURS_07_21.forEach((hr, idx) => {
      const ry = yHrTop - 34 - idx * rowStep;
      page.drawText(hr, {
        x: rightX + 10,
        y: ry - 10,
        size: 8.5,
        font: fontBold,
        color: ROSE_MAIN,
      });
      page.drawLine({
        start: { x: rightX + 44, y: ry - 13 },
        end: { x: rightX + rightW - 10, y: ry - 13 },
        color: ROSE_FAINT,
        thickness: 0.6,
      });
      if (!blank && dData.hours[hr]) {
        page.drawText(dData.hours[hr].slice(0, 52), {
          x: rightX + 47,
          y: ry - 10,
          size: 8.5,
          font: fontReg,
          color: TEXT_DARK,
        });
      }
    });
  };

  const drawQuarterEvalPage = async () => {
    const page = pdfDoc.addPage([A4_W, A4_H]);
    drawHeader(page, `Évaluation Trimestrielle ${year} — T1 à T4`);
    const qData: AgendaQuarterEvalData = blank
      ? (defaultPageData('quarter_eval', String(year)) as AgendaQuarterEvalData)
      : (await getAgendaPage<AgendaQuarterEvalData>('quarter_eval', String(year))).data;

    const topY = A4_H - 105;
    const blkW = (A4_W - 68 - 14) / 2;
    const blkH = 330;
    (['T1', 'T2', 'T3', 'T4'] as const).forEach((q, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const bx = 34 + col * (blkW + 14);
      const by = topY - row * (blkH + 14) - blkH;

      page.drawRectangle({
        x: bx,
        y: by,
        width: blkW,
        height: blkH,
        color: WHITE,
        borderColor: ROSE_LINE,
        borderWidth: 0.8,
      });
      page.drawRectangle({
        x: bx,
        y: by + blkH - 24,
        width: blkW,
        height: 24,
        color: ROSE_LIGHT,
      });
      page.drawText(`${q} — Évaluation & Objectifs`, {
        x: bx + 10,
        y: by + blkH - 16,
        size: 10.5,
        font: fontBold,
        color: ROSE_DARK,
      });
      page.drawText('Évaluation :', {
        x: bx + 10,
        y: by + blkH - 40,
        size: 8.5,
        font: fontBold,
        color: ROSE_MAIN,
      });
      if (!blank && qData.quarters[q]?.evaluation) {
        qData.quarters[q].evaluation
          .split(/\r?\n/)
          .slice(0, 7)
          .forEach((line, li) => {
            page.drawText(line.slice(0, 44), {
              x: bx + 10,
              y: by + blkH - 54 - li * 12,
              size: 8.5,
              font: fontReg,
              color: TEXT_DARK,
            });
          });
      }

      page.drawText('Objectifs :', {
        x: bx + 10,
        y: by + blkH / 2 - 6,
        size: 8.5,
        font: fontBold,
        color: ROSE_MAIN,
      });
      if (!blank && qData.quarters[q]?.objectives) {
        qData.quarters[q].objectives
          .split(/\r?\n/)
          .slice(0, 7)
          .forEach((line, li) => {
            page.drawText(line.slice(0, 44), {
              x: bx + 10,
              y: by + blkH / 2 - 20 - li * 12,
              size: 8.5,
              font: fontReg,
              color: TEXT_DARK,
            });
          });
      }
    });
  };

  const drawMonthEvalPage = async (m: number) => {
    const page = pdfDoc.addPage([A4_W, A4_H]);
    const mKey = `${year}-${String(m).padStart(2, '0')}`;
    drawHeader(page, `Évaluation Mensuelle — ${MONTH_NAMES_FR[m - 1]} ${year} (31 jours)`);
    const mData: AgendaMonthEvalData = blank
      ? (defaultPageData('month_eval', mKey) as AgendaMonthEvalData)
      : (await getAgendaPage<AgendaMonthEvalData>('month_eval', mKey)).data;

    const topY = A4_H - 105;
    const tableH = 685;
    page.drawRectangle({
      x: 34,
      y: topY - tableH,
      width: A4_W - 68,
      height: tableH,
      color: WHITE,
      borderColor: ROSE_LINE,
      borderWidth: 0.8,
    });
    page.drawRectangle({
      x: 34,
      y: topY - 22,
      width: A4_W - 68,
      height: 22,
      color: ROSE_LIGHT,
    });
    page.drawText('Jour', { x: 42, y: topY - 15, size: 9, font: fontBold, color: ROSE_DARK });
    page.drawText('Fait', { x: 82, y: topY - 15, size: 9, font: fontBold, color: ROSE_DARK });
    page.drawText('Commentaire', {
      x: 125,
      y: topY - 15,
      size: 9,
      font: fontBold,
      color: ROSE_DARK,
    });

    const rowStep = (tableH - 26) / 31;
    mData.rows.forEach((rowObj, idx) => {
      const ry = topY - 26 - idx * rowStep;
      page.drawText(String(rowObj.day).padStart(2, '0'), {
        x: 44,
        y: ry - 11,
        size: 8,
        font: fontBold,
        color: TEXT_DARK,
      });
      page.drawRectangle({
        x: 86,
        y: ry - 13,
        width: 9,
        height: 9,
        borderColor: ROSE_MAIN,
        borderWidth: 0.8,
      });
      if (!blank && rowObj.done) {
        page.drawText('X', {
          x: 88,
          y: ry - 11,
          size: 8,
          font: fontBold,
          color: ROSE_MAIN,
        });
      }
      page.drawLine({
        start: { x: 34, y: ry - 16 },
        end: { x: A4_W - 34, y: ry - 16 },
        color: ROSE_FAINT,
        thickness: 0.5,
      });
      if (!blank && rowObj.comment) {
        page.drawText(rowObj.comment.slice(0, 78), {
          x: 125,
          y: ry - 11,
          size: 8,
          font: fontReg,
          color: TEXT_DARK,
        });
      }
    });
  };

  if (scope === 'year') {
    await drawAnnualPage();
    await drawQuarterEvalPage();
    for (let m = 1; m <= 12; m++) {
      await drawMonthEvalPage(m);
    }
    let curMonday = normalizePageKey('week', `${year}-01-01`);
    while (Number(curMonday.slice(0, 4)) <= year) {
      await drawWeekPage(curMonday);
      curMonday = addDaysIso(curMonday, 7);
    }
    if (!blank) {
      const db = await getAgendaDB();
      const allPages = await db.getAllFromIndex('pages', 'by-type', 'day');
      const dayKeys = allPages
        .filter((p) => !p.is_archived && p.page_key.startsWith(`${year}-`))
        .map((p) => p.page_key)
        .sort();
      for (const dk of dayKeys) {
        await drawDayPage(dk);
      }
    } else {
      await drawDayPage(`${year}-01-01`);
    }
  } else if (scope === 'month') {
    await drawMonthEvalPage(month);
    const firstStr = `${year}-${String(month).padStart(2, '0')}-01`;
    let curMonday = normalizePageKey('week', firstStr);
    while (
      Number(curMonday.slice(5, 7)) === month ||
      Number(addDaysIso(curMonday, 6).slice(5, 7)) === month
    ) {
      await drawWeekPage(curMonday);
      curMonday = addDaysIso(curMonday, 7);
    }
  } else if (scope === 'week') {
    await drawWeekPage(normalizePageKey('week', opts.weekStart || `${year}-01-04`));
  } else {
    await drawDayPage(opts.dayDate || `${year}-01-01`);
  }

  // Pied de page "Page X of Y" sur toutes les pages
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    const pageLabel = `Page ${idx + 1} of ${totalPages}`;
    const lw = fontReg.widthOfTextAtSize(pageLabel, 8.5);
    p.drawText(pageLabel, {
      x: A4_W - 36 - lw,
      y: 20,
      size: 8.5,
      font: fontReg,
      color: TEXT_MUTED,
    });
    const leftFooter = `Mon Agenda ${year}${owner ? ` • ${owner}` : ''}`;
    p.drawText(leftFooter, {
      x: 36,
      y: 20,
      size: 8.5,
      font: fontReg,
      color: TEXT_MUTED,
    });
  });

  return pdfDoc.save();
}
