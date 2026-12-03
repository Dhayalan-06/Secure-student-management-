import * as PDFKit from 'pdfkit';
import { join } from 'path';

export interface HallTicketSubjectRow {
  code: string;
  name: string;
  examDate: string;
  examTime: string | null;
  venue?: string | null;
  semester?: number;
}

export interface HallTicketData {
  studentName: string;
  registrationNumber: string;
  departmentName: string;
  departmentId: number;
  age: number;
  semester: number;
  sessionName: string;
  subjects: HallTicketSubjectRow[];
  backgroundImage: Buffer | null;
  isOfficial: boolean;
}

// A4 dimensions in points
const PW  = 595.28;
const PH  = 841.89;
const ML  = 36;
const MR  = PW - 36;
const CW  = MR - ML;      // ≈ 523pt

// Colour palette — Anna University / Pre-Exam Monitoring System aesthetic
const TEAL_HD  = '#10686e'; // dark teal (header bar, table header)
const TEAL_MID = '#187878'; // mid teal (section labels, borders)
const TEAL_LT  = '#e4f4f4'; // very light teal (page tint)
const STRIPE   = '#f0fafa'; // alternating row tint
const INK      = '#0d1f1f'; // near-black body text
const DIM      = '#3a5a5a'; // secondary text
const WHT      = '#ffffff';

const UNIVERSITY_LOGO = join(__dirname, 'assets', 'xyz-logo-128.png');

// ─── Primitives ──────────────────────────────────────────────────────────────

function hline(doc: any, x1: number, x2: number, y: number, w = 0.5, color = TEAL_MID) {
  doc.moveTo(x1, y).lineTo(x2, y).strokeColor(color).lineWidth(w).stroke();
}
function vline(doc: any, x: number, y1: number, y2: number, w = 0.5, color = TEAL_MID) {
  doc.moveTo(x, y1).lineTo(x, y2).strokeColor(color).lineWidth(w).stroke();
}

function filledRect(doc: any, x: number, y: number, w: number, h: number, fill: string) {
  doc.rect(x, y, w, h).fillColor(fill).fill();
}

function strokedRect(doc: any, x: number, y: number, w: number, h: number, color = TEAL_MID, lw = 0.5) {
  doc.rect(x, y, w, h).strokeColor(color).lineWidth(lw).stroke();
}

function cellText(
  doc: any, text: string,
  x: number, y: number, w: number, h: number,
  opts: { bold?: boolean; size?: number; align?: 'left' | 'center' | 'right'; color?: string; pad?: number } = {},
) {
  const size  = opts.size  ?? 8.5;
  const pad   = opts.pad   ?? 5;
  const color = opts.color ?? INK;
  const usableW = w - pad * 2;
  if (usableW <= 0) return;
  doc.font(opts.bold ? 'Times-Bold' : 'Times-Roman').fontSize(size).fillColor(color);
  doc.text(String(text ?? ''), x + pad, y + (h - size) / 2 + 0.5,
    { width: usableW, align: opts.align ?? 'left', lineBreak: false, ellipsis: true });
}

function wrappedCellText(doc: any, text: string, x: number, y: number, w: number, h: number, size = 8.5) {
  const pad = 5;
  doc.font('Times-Roman').fontSize(size).fillColor(INK);
  const str = String(text ?? '');
  const textH = Math.min(h - 4, doc.heightOfString(str, { width: w - pad * 2, lineGap: 0 }));
  doc.save();
  doc.rect(x + 1, y + 1, w - 2, h - 2).clip();
  doc.text(str, x + pad, y + Math.max(2, (h - textH) / 2),
    { width: w - pad * 2, height: h - 4, lineGap: 0, ellipsis: true });
  doc.restore();
}

function fittedText(doc: any, text: string, x: number, y: number, w: number, h: number,
  opts: { bold?: boolean; size?: number; minSize?: number; align?: 'left' | 'center'; color?: string; pad?: number } = {}) {
  const str  = String(text ?? '');
  const pad  = opts.pad  ?? 5;
  const font = opts.bold ? 'Times-Bold' : 'Times-Roman';
  let size = opts.size ?? 8.5;
  doc.font(font);
  while (size > (opts.minSize ?? 7) && doc.fontSize(size).widthOfString(str) > w - pad * 2) size -= 0.25;
  doc.fontSize(size).fillColor(opts.color ?? INK);
  const tw = doc.widthOfString(str);
  const tx = opts.align === 'center' ? x + (w - tw) / 2 : x + pad;
  doc.text(str, tx, y + (h - size) / 2 - 0.5, { lineBreak: false });
}

// ─── Main renderer ────────────────────────────────────────────────────────────

export function renderHallTicketPdf(data: HallTicketData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const Doc: any = PDFKit;
    const doc = new Doc({ size: 'A4', margin: 0 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end',  () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Page background — very light teal wash
    filledRect(doc, 0, 0, PW, PH, TEAL_LT);
    // White content card
    filledRect(doc, ML - 2, ML - 2, CW + 4, PH - ML * 2 + 4, WHT);
    strokedRect(doc, ML - 2, ML - 2, CW + 4, PH - ML * 2 + 4, TEAL_MID, 0.8);

    let y = ML;

    // ── UNIVERSITY HEADER BAR ────────────────────────────────────────────────
    const HDR_H = 56;
    filledRect(doc, ML, y, CW, HDR_H, TEAL_HD);

    // Logo
    const logoSize = 36;
    const logoX = ML + 10;
    const logoY = y + (HDR_H - logoSize) / 2;
    let logoDrawn = false;
    if (data.backgroundImage) {
      try {
        doc.image(data.backgroundImage, logoX, logoY, { fit: [logoSize, logoSize], align: 'center', valign: 'center' });
        logoDrawn = true;
      } catch { /* fall through */ }
    }
    if (!logoDrawn) {
      doc.image(UNIVERSITY_LOGO, logoX, logoY, { width: logoSize, height: logoSize });
    }

    // University name + "HALL TICKET"
    const titleX = ML + logoSize + 20;
    const titleW = CW - logoSize - 24;
    doc.font('Times-Bold').fontSize(16).fillColor(WHT)
      .text('XYZ UNIVERSITY', titleX, y + 10, { width: titleW, lineBreak: false });
    doc.font('Times-Roman').fontSize(10).fillColor('#c8ecec')
      .text('Pre-Examination Monitoring System  ·  Hall Ticket', titleX, y + 32, { width: titleW, lineBreak: false });

    y += HDR_H;

    // ── SESSION NAME BAR ─────────────────────────────────────────────────────
    const SESSION_H = 20;
    filledRect(doc, ML, y, CW, SESSION_H, '#d0eaea');
    hline(doc, ML, MR, y, 0.5, TEAL_MID);
    hline(doc, ML, MR, y + SESSION_H, 0.5, TEAL_MID);
    cellText(doc, data.sessionName || 'Examination Session', ML, y, CW, SESSION_H,
      { bold: false, size: 8, color: TEAL_HD, align: 'center' });
    y += SESSION_H;

    // ── STUDENT DETAILS BOX ──────────────────────────────────────────────────
    const DET_ROW_H = 22;
    const LBL_W = 120;
    const detailRows: [string, string][] = [
      ['Register Number', data.registrationNumber ?? '—'],
      ['Name of Candidate', data.studentName ?? '—'],
      ['Department / Branch', `${data.departmentName ?? '—'}  (ID: ${data.departmentId})`],
      ['Degree & Semester', `B.Tech. ${data.departmentName ?? ''}  ·  Semester ${data.semester}${data.age ? `  ·  Age: ${data.age}` : ''}`],
    ];

    for (let i = 0; i < detailRows.length; i++) {
      const [label, value] = detailRows[i];
      const rowY = y + i * DET_ROW_H;
      if (i % 2 === 1) filledRect(doc, ML, rowY, CW, DET_ROW_H, STRIPE);
      hline(doc, ML, MR, rowY + DET_ROW_H, 0.4, '#b8d8d8');
      vline(doc, ML + LBL_W, rowY, rowY + DET_ROW_H, 0.4, '#b8d8d8');
      cellText(doc, label, ML, rowY, LBL_W, DET_ROW_H, { bold: true, size: 7.5, color: TEAL_MID });
      cellText(doc, value, ML + LBL_W, rowY, CW - LBL_W, DET_ROW_H, { size: 8.5, color: INK });
    }
    y += detailRows.length * DET_ROW_H;

    // ── SUBJECT TABLE ────────────────────────────────────────────────────────
    const colW  = [30, 88, 220, 90, CW - 30 - 88 - 220 - 90]; // Sem | Code | Title | Date | Time
    const heads = ['Sem', 'Subject Code', 'Subject Title', 'Exam Date', 'Time'];
    const SUBHDR_H = 24;
    const SUBROW_H = 26;
    const footerH  = 68;

    const drawTableHeader = () => {
      filledRect(doc, ML, y, CW, SUBHDR_H, TEAL_HD);
      let x = ML;
      for (let i = 0; i < colW.length; i++) {
        if (i > 0) vline(doc, x, y, y + SUBHDR_H, 0.6, '#5aacac');
        fittedText(doc, heads[i], x, y, colW[i], SUBHDR_H,
          { bold: true, size: 8.5, minSize: 7, align: 'center', color: WHT });
        x += colW[i];
      }
      hline(doc, ML, MR, y + SUBHDR_H, 0.6, TEAL_MID);
      y += SUBHDR_H;
    };

    const drawTableRow = (subj: HallTicketSubjectRow | undefined, rowIndex: number) => {
      if (rowIndex % 2 === 0) filledRect(doc, ML, y, CW, SUBROW_H, STRIPE);
      hline(doc, ML, MR, y + SUBROW_H, 0.3, '#c0dcdc');
      let x = ML;
      for (let i = 0; i < colW.length; i++) {
        if (i > 0) vline(doc, x, y, y + SUBROW_H, 0.3, '#b8d8d8');
        x += colW[i];
      }
      if (subj) {
        x = ML;
        const vals = [
          String(subj.semester ?? data.semester),
          subj.code,
          subj.name,
          subj.examDate ?? '',
          subj.examTime ?? '',
        ];
        for (let i = 0; i < colW.length; i++) {
          if (i === 2) {
            wrappedCellText(doc, vals[i], x, y, colW[i], SUBROW_H, 8);
          } else {
            fittedText(doc, vals[i], x, y, colW[i], SUBROW_H,
              { size: i === 1 ? 8.5 : 8, minSize: 7, align: 'center', color: i === 1 ? TEAL_HD : INK });
          }
          x += colW[i];
        }
      }
      y += SUBROW_H;
    };

    // Outer border around the whole table
    strokedRect(doc, ML, y, CW, 1, TEAL_MID, 0.8); // top border line before header

    drawTableHeader();

    const rowCount = Math.max(data.subjects.length, 10);
    for (let r = 0; r < rowCount; r++) {
      if (y + SUBROW_H + footerH > PH - ML) {
        strokedRect(doc, ML, y, CW, 0, TEAL_MID, 0.8);
        doc.addPage();
        filledRect(doc, 0, 0, PW, PH, TEAL_LT);
        filledRect(doc, ML - 2, ML - 2, CW + 4, PH - ML * 2 + 4, WHT);
        strokedRect(doc, ML - 2, ML - 2, CW + 4, PH - ML * 2 + 4, TEAL_MID, 0.8);
        y = ML;
        drawTableHeader();
      }
      drawTableRow(data.subjects[r], r);
    }

    // Bottom border of table
    hline(doc, ML, MR, y, 0.8, TEAL_MID);

    // ── FOOTER (3-column) ────────────────────────────────────────────────────
    const F1W = 110;
    const F2W = 210;
    const F3W = CW - F1W - F2W;
    const FLBL_H = 20;
    const FVAL_H = footerH - FLBL_H;

    filledRect(doc, ML,          y, F1W, FLBL_H, TEAL_HD);
    filledRect(doc, ML + F1W,    y, F2W, FLBL_H, TEAL_HD);
    filledRect(doc, ML + F1W + F2W, y, F3W, FLBL_H, TEAL_HD);

    const footLabels = ['No. of Subjects', 'Candidate Signature', 'Authorized Signature'];
    const footX = [ML, ML + F1W, ML + F1W + F2W];
    const footW = [F1W, F2W, F3W];
    for (let i = 0; i < 3; i++) {
      if (i > 0) vline(doc, footX[i], y, y + footerH, 0.6, '#5aacac');
      fittedText(doc, footLabels[i], footX[i], y, footW[i], FLBL_H,
        { bold: true, size: 8, align: 'center', color: WHT });
    }
    hline(doc, ML, MR, y + FLBL_H, 0.5, TEAL_MID);
    strokedRect(doc, ML, y, CW, footerH, TEAL_MID, 0.8);

    y += FLBL_H;

    // Subject count
    fittedText(doc, String(data.subjects.length), ML, y, F1W, FVAL_H,
      { bold: true, size: 22, align: 'center', color: TEAL_HD });

    // Candidate signature — italic name slightly tilted
    const sigX = ML + F1W;
    const sigCX = sigX + F2W / 2;
    const sigCY = y + FVAL_H / 2;
    const sigName = data.studentName ?? '';
    let sigSz = 14;
    doc.font('Times-Italic');
    while (sigSz > 8 && doc.fontSize(sigSz).widthOfString(sigName) > F2W - 24) sigSz -= 0.5;
    doc.fontSize(sigSz);
    const sigNW = doc.widthOfString(sigName);
    doc.save();
    doc.rotate(-5, { origin: [sigCX, sigCY] });
    doc.fillColor(INK).text(sigName, sigCX - sigNW / 2, sigCY - sigSz / 2, { lineBreak: false });
    const ulY = sigCY + sigSz / 2 + 2;
    doc.moveTo(sigCX - sigNW / 2 - 4, ulY).lineTo(sigCX + sigNW / 2 + 4, ulY)
      .strokeColor('#336666').lineWidth(0.5).stroke();
    doc.restore();

    // Authorized signature — cursive "Bhargav" + stamp
    {
      const authX  = ML + F1W + F2W;
      const authCX = authX + F3W / 2;
      const authCY = y + FVAL_H / 2;
      const sx = authCX - 38;
      const sy = authCY + 4;

      doc.save();
      doc.lineCap('round').lineJoin('round');
      doc.strokeColor(INK);

      // B
      doc.lineWidth(0.9)
        .moveTo(sx, sy + 7).lineTo(sx, sy - 9).stroke();
      doc.lineWidth(0.8)
        .moveTo(sx, sy - 9)
        .bezierCurveTo(sx + 8, sy - 13, sx + 14, sy - 5, sx + 8, sy - 1).stroke();
      doc.moveTo(sx + 8, sy - 1)
        .bezierCurveTo(sx + 16, sy + 3, sx + 18, sy + 8, sx + 8, sy + 7)
        .bezierCurveTo(sx + 3, sy + 7, sx, sy + 7, sx, sy + 7).stroke();
      // h
      doc.lineWidth(0.7)
        .moveTo(sx + 8, sy - 1)
        .bezierCurveTo(sx + 15, sy - 11, sx + 20, sy + 4, sx + 26, sy - 1).stroke();
      // a
      doc.moveTo(sx + 26, sy - 1)
        .bezierCurveTo(sx + 29, sy - 6, sx + 35, sy + 4, sx + 38, sy - 2).stroke();
      // r
      doc.lineWidth(0.65)
        .moveTo(sx + 38, sy - 2)
        .bezierCurveTo(sx + 41, sy - 6, sx + 44, sy + 2, sx + 45, sy - 2).stroke();
      // g
      doc.moveTo(sx + 45, sy - 2)
        .bezierCurveTo(sx + 48, sy - 7, sx + 53, sy + 6, sx + 50, sy + 10)
        .bezierCurveTo(sx + 47, sy + 14, sx + 41, sy + 13, sx + 42, sy + 8).stroke();
      // a
      doc.lineWidth(0.7)
        .moveTo(sx + 50, sy + 4)
        .bezierCurveTo(sx + 54, sy - 6, sx + 60, sy + 4, sx + 62, sy - 3).stroke();
      // v
      doc.moveTo(sx + 62, sy - 3)
        .bezierCurveTo(sx + 65, sy - 8, sx + 68, sy + 2, sx + 66, sy + 5)
        .bezierCurveTo(sx + 67, sy + 1, sx + 70, sy - 4, sx + 70, sy - 4).stroke();
      // underline
      doc.lineWidth(0.5)
        .moveTo(sx - 3, sy + 12)
        .bezierCurveTo(sx + 22, sy + 16, sx + 52, sy + 14, sx + 72, sy + 9).stroke();

      doc.restore();

      // Stamp
      doc.save();
      doc.translate(authCX + 20, authCY - 4);
      doc.rotate(-16);
      doc.opacity(0.35);
      const stampR = 15;
      const sc = TEAL_HD;
      doc.circle(0, 0, stampR).strokeColor(sc).lineWidth(1.3).stroke();
      doc.circle(0, 0, stampR - 3).strokeColor(sc).lineWidth(0.4).stroke();
      const arcTxt = 'XYZ UNIVERSITY';
      const arcR = stampR - 2;
      doc.font('Times-Bold').fontSize(4).fillColor(sc);
      for (let i = 0; i < arcTxt.length; i++) {
        const deg = 193 + (i / (arcTxt.length - 1)) * 154;
        const rad = (deg * Math.PI) / 180;
        doc.save();
        doc.translate(arcR * Math.cos(rad), arcR * Math.sin(rad));
        doc.rotate(deg + 90);
        doc.text(arcTxt[i], -1.5, -2.5, { lineBreak: false });
        doc.restore();
      }
      doc.font('Times-Bold').fontSize(4.5).fillColor(sc);
      const pw = doc.widthOfString('PRINCIPAL');
      doc.text('PRINCIPAL', -pw / 2, -3, { lineBreak: false });
      doc.moveTo(-(stampR - 5), 2).lineTo(stampR - 5, 2).strokeColor(sc).lineWidth(0.3).stroke();
      doc.restore();
    }

    y += FVAL_H;

    // ── SYSTEM FOOTER ────────────────────────────────────────────────────────
    doc.font('Helvetica').fontSize(6).fillColor('#669999')
      .text('This hall ticket is system-generated. Valid only when presented with a photo ID. · XYZ University',
        ML, y + 6, { width: CW, align: 'center' });

    doc.end();
  });
}
