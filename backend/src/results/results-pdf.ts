import * as PDFKit from 'pdfkit';
import { join } from 'path';
import type { ConsolidatedMemo, ResultSheets, SemesterSheet, SheetStudent, SheetTotals } from './results-sheet';

// Same palette and A4 frame as the hall ticket so both documents read as one set.
const PW = 595.28;
const PH = 841.89;
const ML = 36;
const MR = PW - 36;
const CW = MR - ML;
const BOTTOM = PH - ML - 24; // keep clear of the per-page footer line
const TEAL_HD = '#10686e';
const TEAL_MID = '#187878';
const TEAL_LT = '#e4f4f4';
const STRIPE = '#f0fafa';
const BAND = '#d6eded';
const INK = '#0d1f1f';
const DIM = '#3a5a5a';
const FAIL = '#a12a2a';
const WHT = '#ffffff';

const UNIVERSITY_LOGO = join(__dirname, '..', 'hallticket', 'assets', 'xyz-logo-128.png');
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

type Align = 'left' | 'center' | 'right';
interface Column { head: string; width: number; align?: Align }

function vline(doc: any, x: number, y1: number, y2: number, w = 0.5, color = TEAL_MID) {
  doc.moveTo(x, y1).lineTo(x, y2).strokeColor(color).lineWidth(w).stroke();
}
function hline(doc: any, x1: number, x2: number, y: number, w = 0.5, color = TEAL_MID) {
  doc.moveTo(x1, y).lineTo(x2, y).strokeColor(color).lineWidth(w).stroke();
}

/** Single-line text that shrinks (down to 6pt) to fit its cell instead of overflowing. */
function fitted(doc: any, text: string, x: number, y: number, w: number, h: number,
  opts: { bold?: boolean; size?: number; align?: Align; color?: string } = {}) {
  const str = String(text ?? '');
  const pad = 5;
  let size = opts.size ?? 8.5;
  doc.font(opts.bold ? 'Times-Bold' : 'Times-Roman');
  while (size > 6 && doc.fontSize(size).widthOfString(str) > w - pad * 2) size -= 0.25;
  doc.fontSize(size).fillColor(opts.color ?? INK);
  const width = Math.min(doc.widthOfString(str), w - pad * 2);
  const tx = opts.align === 'center' ? x + (w - width) / 2 : opts.align === 'right' ? x + w - pad - width : x + pad;
  doc.text(str, tx, y + (h - size) / 2 - 0.5, { lineBreak: false, width: w - pad * 2, ellipsis: true });
}

function pageFrame(doc: any) {
  doc.rect(0, 0, PW, PH).fillColor(TEAL_LT).fill();
  doc.rect(ML - 2, ML - 2, CW + 4, PH - ML * 2 + 4).fillColor(WHT).fill();
  doc.rect(ML - 2, ML - 2, CW + 4, PH - ML * 2 + 4).strokeColor(TEAL_MID).lineWidth(0.8).stroke();
}

function newDocument(title: string) {
  const Doc: any = PDFKit;
  return new Doc({ size: 'A4', margin: 0, bufferPages: true, info: { Title: title, Author: 'XYZ University' } });
}

function collect(doc: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

/** University bar, document title and the candidate details box. Returns the next y. */
function documentHead(doc: any, title: string, student: SheetStudent, extra: [string, string][] = []) {
  pageFrame(doc);
  let y = ML;
  const HDR_H = 56;
  doc.rect(ML, y, CW, HDR_H).fillColor(TEAL_HD).fill();
  doc.image(UNIVERSITY_LOGO, ML + 10, y + 10, { width: 36, height: 36 });
  doc.font('Times-Bold').fontSize(16).fillColor(WHT).text('XYZ UNIVERSITY', ML + 56, y + 10, { lineBreak: false });
  doc.font('Times-Roman').fontSize(10).fillColor('#c8ecec')
    .text('Office of the Controller of Examinations', ML + 56, y + 32, { lineBreak: false });
  y += HDR_H + 18;

  doc.font('Times-Bold').fontSize(16).fillColor(INK).text(title, ML, y, { width: CW, align: 'center' });
  y += 28;

  const DET_H = 17;
  const LBL_W = 110;
  const details: [string, string][] = [
    ['Register Number :', student.registrationNumber],
    ['Name :', student.name.toUpperCase()],
    ['Branch :', student.branch],
    ...extra,
  ];
  const boxTop = y;
  for (const [label, value] of details) {
    const isReg = label.startsWith('Register');
    fitted(doc, label, ML, y, LBL_W, DET_H, { bold: true, size: 8.5, color: DIM });
    fitted(doc, value, ML + LBL_W, y, CW - LBL_W, DET_H, { bold: isReg, size: 9.5, color: isReg ? TEAL_HD : INK });
    y += DET_H;
  }
  y += 4;
  doc.rect(ML, boxTop - 4, CW, y - boxTop + 4).strokeColor(TEAL_MID).lineWidth(0.6).stroke();
  return y + 10;
}

/**
 * Draws a bordered table that continues onto new pages, repeating its header row.
 * Each body item is either a data row or a full-width band (used for semester headings).
 */
type TableItem = { cells: string[]; fail?: boolean } | { band: string };
function table(doc: any, top: number, columns: Column[], items: TableItem[], rowH = 16) {
  const HEAD_H = 18;
  let y = top;
  let tableTop = y;
  const border = () => doc.rect(ML, tableTop, CW, y - tableTop).strokeColor(TEAL_MID).lineWidth(0.8).stroke();
  const header = () => {
    tableTop = y;
    doc.rect(ML, y, CW, HEAD_H).fillColor(TEAL_HD).fill();
    let x = ML;
    columns.forEach((column, i) => {
      if (i > 0) vline(doc, x, y, y + HEAD_H, 0.6, '#5aacac');
      fitted(doc, column.head, x, y, column.width, HEAD_H, { bold: true, size: 8.5, align: 'center', color: WHT });
      x += column.width;
    });
    y += HEAD_H;
  };
  header();
  let stripe = 0;
  items.forEach((item) => {
    // Never strand a band heading at the foot of a page without at least one row under it.
    const needed = 'band' in item ? rowH * 2 + 2 : rowH;
    if (y + needed > BOTTOM) {
      border();
      doc.addPage();
      pageFrame(doc);
      y = ML;
      header();
    }
    if ('band' in item) {
      doc.rect(ML, y, CW, rowH + 2).fillColor(BAND).fill();
      fitted(doc, item.band, ML, y, CW, rowH + 2, { bold: true, size: 8.5, color: TEAL_HD });
      hline(doc, ML, MR, y + rowH + 2, 0.5, '#9fcaca');
      y += rowH + 2;
      stripe = 0;
      return;
    }
    if (stripe++ % 2 === 0) doc.rect(ML, y, CW, rowH).fillColor(STRIPE).fill();
    let x = ML;
    item.cells.forEach((value, i) => {
      if (i > 0) vline(doc, x, y, y + rowH, 0.3, '#b8d8d8');
      const failed = Boolean(item.fail) && i >= item.cells.length - 2;
      fitted(doc, value, x, y, columns[i].width, rowH, {
        size: 8.5, align: columns[i].align ?? 'center', color: failed ? FAIL : INK, bold: failed,
      });
      x += columns[i].width;
    });
    hline(doc, ML, MR, y + rowH, 0.3, '#c0dcdc');
    y += rowH;
  });
  border();
  return y;
}

function ensureSpace(doc: any, y: number, needed: number) {
  if (y + needed <= BOTTOM) return y;
  doc.addPage();
  pageFrame(doc);
  return ML + 6;
}

/** A row of labelled figures (e.g. Percentage 78.43 %) in a tinted strip. */
function figures(doc: any, y: number, items: [string, string][]) {
  const H = 34;
  y = ensureSpace(doc, y, H + 8);
  doc.rect(ML, y, CW, H).fillColor(TEAL_LT).fill();
  doc.rect(ML, y, CW, H).strokeColor(TEAL_MID).lineWidth(0.6).stroke();
  const w = CW / items.length;
  items.forEach(([label, value], i) => {
    const x = ML + i * w;
    if (i > 0) vline(doc, x, y + 5, y + H - 5, 0.4, '#9fcaca');
    fitted(doc, label.toUpperCase(), x, y + 3, w, 12, { size: 6.5, align: 'center', color: DIM, bold: true });
    fitted(doc, value, x, y + 15, w, 16, { size: 10.5, align: 'center', bold: true, color: value === 'RA' ? FAIL : TEAL_HD });
  });
  return y + H + 10;
}

function legendAndDisclaimer(doc: any, y: number, legend: string, disclaimer: string) {
  y = ensureSpace(doc, y, 96);
  doc.font('Times-Bold').fontSize(10).fillColor(TEAL_HD).text('Legends', ML, y, { width: CW, align: 'center', underline: true });
  y = doc.y + 4;
  doc.font('Times-Roman').fontSize(8.5).fillColor(INK).text(legend, ML + 8, y, { width: CW - 16, align: 'center' });
  y = doc.y + 10;
  doc.font('Times-Bold').fontSize(9).fillColor(INK)
    .text('Disclaimer: ', ML + 8, y, { continued: true, underline: true, width: CW - 16, align: 'justify' })
    .font('Times-Roman').text(disclaimer, { underline: false });
}

// Stamp the generation line on every page so a loose sheet is still traceable.
function footers(doc: any, generatedAt: string, label: string) {
  const pages = doc.bufferedPageRange();
  for (let i = pages.start; i < pages.start + pages.count; i++) {
    doc.switchToPage(i);
    doc.font('Helvetica').fontSize(6).fillColor('#669999')
      .text(`${label} · System-generated on ${generatedAt} · XYZ University · Page ${i + 1} of ${pages.count}`,
        ML, PH - ML - 14, { width: CW, align: 'center', lineBreak: false });
  }
}

const mark = (value: number | null, max: number | null) => (value === null ? '—' : max ? `${value} / ${max}` : String(value));
const pct = (totals: SheetTotals) => (totals.percentage === null ? '—' : `${totals.percentage.toFixed(2)} %`);
const semesterLabel = (n: number) => `Semester ${String(n).padStart(2, '0')} (${ROMAN[n - 1] ?? n})`;

export function renderSemesterMarksheetPdf(sheets: ResultSheets, sheet: SemesterSheet): Promise<Buffer> {
  const doc = newDocument(`Semester ${sheet.semester} Marksheet · ${sheets.student.name}`);
  const done = collect(doc);
  let y = documentHead(doc, 'Semester Marksheet', sheets.student, [['Semester :', semesterLabel(sheet.semester)]]);

  const fixed = 62 + 52 + 52 + 52 + 36 + 34 + 30 + 46;
  const columns: Column[] = [
    { head: 'Subject Code', width: 62 },
    { head: 'Subject Title', width: CW - fixed, align: 'left' },
    { head: 'Internal', width: 52 },
    { head: 'External', width: 52 },
    { head: 'Total / 100', width: 52 },
    { head: 'Credits', width: 36 },
    { head: 'Grade', width: 34 },
    { head: 'GP', width: 30 },
    { head: 'Result', width: 46 },
  ];
  y = table(doc, y, columns, sheet.rows.map(row => ({
    fail: row.result === 'RA',
    cells: [row.subjectCode, row.subjectName, mark(row.internal, row.maxInternal), mark(row.external, row.maxExternal),
      row.total === null ? '—' : row.total.toFixed(2), String(row.credits), row.grade ?? '—',
      row.gradePoint === null ? '—' : String(row.gradePoint), row.result],
  })), 17);

  const t = sheet.totals;
  y = figures(doc, y + 12, [
    ['Subjects', String(t.subjects)],
    ['Passed', String(t.passed)],
    ['Re-appearance', String(t.reappear)],
    ['Percentage', pct(t)],
    ['Credits earned', String(t.credits)],
    ['SGPA', t.sgpa === null ? '—' : t.sgpa.toFixed(2)],
    ['Result', t.result],
  ]);
  if (sheet.source === 'imported') {
    doc.font('Times-Italic').fontSize(7.5).fillColor(DIM).text(
      'Historical marksheet: the external mark is out of 100 and carries 60% of the total when an internal mark is recorded.',
      ML, y - 4, { width: CW, align: 'center' });
    y = doc.y + 10;
  }
  legendAndDisclaimer(doc, y + 4, sheets.legend, sheets.disclaimer);
  footers(doc, sheets.generatedAt, `Semester ${sheet.semester} Marksheet`);
  doc.end();
  return done;
}

export function renderConsolidatedMemoPdf(memo: ConsolidatedMemo): Promise<Buffer> {
  const doc = newDocument(`Consolidated Marks Memo · ${memo.student.name}`);
  const done = collect(doc);
  let y = documentHead(doc, 'Consolidated Marks Memo', memo.student, [['Semesters :', 'I to VIII (all released)']]);

  const fixed = 72 + 62 + 46 + 54;
  const columns: Column[] = [
    { head: 'Subject Code', width: 72 },
    { head: 'Subject Title', width: CW - fixed, align: 'left' },
    { head: 'Total / 100', width: 62 },
    { head: 'Grade', width: 46 },
    { head: 'Result', width: 54 },
  ];
  const items: TableItem[] = memo.semesters.flatMap(sheet => [
    { band: `${semesterLabel(sheet.semester)}   ·   ${sheet.totals.subjects} subject${sheet.totals.subjects === 1 ? '' : 's'}   ·   ${pct(sheet.totals)}   ·   Grade ${sheet.totals.grade ?? '—'}   ·   ${sheet.totals.result}` },
    ...sheet.rows.map(row => ({
      fail: row.result === 'RA',
      cells: [row.subjectCode, row.subjectName, row.total === null ? '—' : row.total.toFixed(2), row.grade ?? '—', row.result],
    })),
  ]);
  y = table(doc, y, columns, items, 14);

  // Semester-wise abstract, then the aggregate across all eight semesters.
  y = ensureSpace(doc, y + 14, 18 * 10 + 20);
  doc.font('Times-Bold').fontSize(10).fillColor(TEAL_HD).text('Semester-wise Abstract', ML, y, { width: CW, align: 'center' });
  y = doc.y + 6;
  const share = CW / 7;
  y = table(doc, y, [
    { head: 'Semester', width: share }, { head: 'Subjects', width: share }, { head: 'Marks', width: share },
    { head: 'Percentage', width: share }, { head: 'Credits', width: share }, { head: 'SGPA', width: share }, { head: 'Result', width: share },
  ], memo.semesters.map(sheet => ({
    fail: sheet.totals.result === 'RA',
    cells: [ROMAN[sheet.semester - 1], String(sheet.totals.subjects),
      sheet.totals.maxMarks ? `${sheet.totals.marks.toFixed(2)} / ${sheet.totals.maxMarks}` : '—',
      pct(sheet.totals), String(sheet.totals.credits), sheet.totals.sgpa === null ? '—' : sheet.totals.sgpa.toFixed(2), sheet.totals.result],
  })), 16);

  const o = memo.overall;
  y = figures(doc, y + 12, [
    ['Subjects', String(o.subjects)],
    ['Passed', String(o.passed)],
    ['Re-appearance', String(o.reappear)],
    ['Credits', String(o.credits)],
    ['Percentage', pct(o)],
    ['CGPA', o.cgpa === null ? '—' : o.cgpa.toFixed(2)],
    ['Grade', o.grade ?? '—'],
    ['Result', o.result],
  ]);
  legendAndDisclaimer(doc, y + 4, memo.legend, memo.disclaimer);
  footers(doc, memo.generatedAt, 'Consolidated Marks Memo');
  doc.end();
  return done;
}
