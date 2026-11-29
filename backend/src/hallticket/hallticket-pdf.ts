import * as PDFKit from 'pdfkit';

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
  backgroundImagePath: string | null; // reserved for future logo use
  isOfficial: boolean;
}

// A4 dimensions in points
const PW = 595.28;
const PH = 841.89;
const ML = 30;           // left margin
const MR = PW - 30;     // right edge
const CW = MR - ML;     // content width  ≈ 535pt

const INK  = '#111111';
const RULE = '#2a2a2a';
const DIM  = '#555555';

// ─── Primitives ──────────────────────────────────────────────────────────────

function vline(doc: any, x: number, y1: number, y2: number) {
  doc.moveTo(x, y1).lineTo(x, y2).strokeColor(RULE).lineWidth(0.5).stroke();
}
function box(doc: any, x: number, y: number, w: number, h: number, fill?: string) {
  if (fill) {
    doc.rect(x, y, w, h).fillColor(fill).fill();
  }
  doc.rect(x, y, w, h).strokeColor(RULE).lineWidth(0.5).stroke();
}

/** Place text in a cell, vertically centred, side-padded, clipped with ellipsis. */
function cell(
  doc: any,
  text: string,
  x: number, y: number, w: number, h: number,
  opts: { bold?: boolean; size?: number; align?: 'left' | 'center' | 'right'; pad?: number; noWrap?: boolean } = {},
) {
  const size = opts.size ?? 8;
  const pad  = opts.pad  ?? 4;
  const usableW = w - pad * 2;
  if (usableW <= 0) return;
  const str = text ?? '';
  doc.font(opts.bold ? 'Times-Bold' : 'Times-Roman').fontSize(size).fillColor(INK);

  if (opts.noWrap) {
    // PDFKit wraps at hyphens whenever a `width` is passed, even with lineBreak:false.
    // Work-around: render without a width argument (no wrap at all), and confine the
    // text using a clip rect so it cannot bleed into the adjacent cell.
    const textW = doc.widthOfString(str);
    let tx = x + pad;
    if (opts.align === 'center') tx = x + pad + Math.max(0, (usableW - textW) / 2);
    else if (opts.align === 'right') tx = x + w - pad - Math.min(textW, usableW);
    doc.save();
    doc.rect(x, y, w, h).clip();
    doc.text(str, tx, y + (h - size) / 2 + 0.5, { lineBreak: false });
    doc.restore();
  } else {
    doc.text(str, x + pad, y + (h - size) / 2 + 0.5,
      { width: usableW, align: opts.align ?? 'left', lineBreak: false, ellipsis: true });
  }
}

/** Keep identifiers on one line while using the largest size that fits. */
function fittedCell(doc: any, text: string, x: number, y: number, w: number, h: number,
  opts: { bold?: boolean; size?: number; minSize?: number; align?: 'left' | 'center' } = {}) {
  const value = String(text ?? '');
  const pad = 5;
  const font = opts.bold ? 'Times-Bold' : 'Times-Roman';
  let size = opts.size ?? 9;
  doc.font(font);
  while (size > (opts.minSize ?? 7) && doc.fontSize(size).widthOfString(value) > w - 2 * pad) size -= 0.25;
  doc.fontSize(size).fillColor(INK);
  const textWidth = doc.widthOfString(value);
  const tx = opts.align === 'center' ? x + (w - textWidth) / 2 : x + pad;
  doc.text(value, tx, y + (h - size) / 2 - 1, { lineBreak: false });
}

function wrappedCell(doc: any, text: string, x: number, y: number, w: number, h: number, size = 8) {
  const pad = 5;
  doc.font('Times-Roman').fontSize(size).fillColor(INK);
  const value = String(text ?? '');
  const textHeight = Math.min(h - 4, doc.heightOfString(value, { width: w - pad * 2, lineGap: 0 }));
  doc.save();
  doc.rect(x + 1, y + 1, w - 2, h - 2).clip();
  doc.text(value, x + pad, y + Math.max(2, (h - textHeight) / 2),
    { width: w - pad * 2, height: h - 4, lineGap: 0, ellipsis: true });
  doc.restore();
}

// ─── PDF renderer ────────────────────────────────────────────────────────────

export function renderHallTicketPdf(data: HallTicketData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const Doc: any = PDFKit;
    const doc = new Doc({ size: 'A4', margin: 0 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end',  () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    let y = ML;

    // Draft banner intentionally removed — all tickets render the same regardless of isOfficial

    // ── HEADER ──────────────────────────────────────────────────────────────
    const HDR_H = 62;
    box(doc, ML, y, CW, HDR_H);

    // Logo circle — use uploaded logo image if available, else placeholder text
    const logoX = ML + 12;
    const logoY = y + 8;
    const logoR = 22;
    doc.circle(logoX + logoR, logoY + logoR, logoR).strokeColor(RULE).lineWidth(0.5).stroke();
    if (data.backgroundImagePath) {
      try {
        doc.save();
        doc.circle(logoX + logoR, logoY + logoR, logoR).clip();
        doc.image(data.backgroundImagePath, logoX, logoY, { width: logoR * 2, height: logoR * 2, cover: [logoR * 2, logoR * 2] });
        doc.restore();
      } catch {
        // If the image can't be loaded fall back to text placeholder silently
        doc.font('Times-Bold').fontSize(8.5).fillColor(INK)
          .text('XYZ', logoX, logoY + logoR - 5, { width: logoR * 2, align: 'center', lineBreak: false });
      }
    } else {
      doc.font('Times-Bold').fontSize(8.5).fillColor(INK)
        .text('XYZ', logoX, logoY + logoR - 5, { width: logoR * 2, align: 'center', lineBreak: false });
      doc.font('Times-Roman').fontSize(5).fillColor(DIM)
        .text('★  ★  ★', logoX, logoY + logoR + 7, { width: logoR * 2, align: 'center', lineBreak: false });
    }

    // Title block
    const titleX = ML + 68;
    const titleW = CW - 70;
    doc.font('Times-Bold').fontSize(15).fillColor(INK)
      .text('XYZ UNIVERSITY HALL TICKET', titleX, y + 10, { width: titleW, lineBreak: false });
    doc.font('Times-Roman').fontSize(9).fillColor(DIM)
      .text(data.sessionName || 'Application for Examination', titleX, y + 32, { width: titleW, lineBreak: false });

    y += HDR_H;

    // ── INFO TABLE (3 rows) ──────────────────────────────────────────────────
    // Columns:  [label1 | value1 || label2 | value2]
    const L1W  = 108;              // label col 1 — "Department Name & ID"
    const LH_W = Math.round(CW * 0.60); // left half (label1 + value1)
    const V1W  = LH_W - L1W;      // ≈ 213pt — wide value
    const X2   = ML + LH_W;       // right half starts
    const L2W  = 88;               // label col 2 — "Register Number"
    const V2W  = CW - LH_W - L2W; // remaining

    const INFO_H = 24;             // taller rows give values breathing room
    const infoRows: [string, string, string, string][] = [
      ['Department Name & ID',  `${(data.departmentName ?? '').toUpperCase()} :: ${data.departmentId}`,
       'Register Number',        data.registrationNumber ?? '—'],
      ['Name of the Candidate', data.studentName ?? '—',
       'Age',                    data.age ? String(data.age) : '—'],
      ['Degree & Branch',       `B.Tech. ${data.departmentName ?? ''}`,
       'Semester',               String(data.semester)],
    ];

    for (const [l1, v1, l2, v2] of infoRows) {
      box(doc, ML, y, CW, INFO_H);
      vline(doc, ML + L1W,  y, y + INFO_H);
      vline(doc, X2,         y, y + INFO_H);
      vline(doc, X2 + L2W,  y, y + INFO_H);

      cell(doc, l1, ML,            y, L1W,  INFO_H, { bold: true,  size: 7.5 });
      cell(doc, v1, ML + L1W,      y, V1W,  INFO_H, { size: 8.5 });
      cell(doc, l2, X2,            y, L2W,  INFO_H, { bold: true,  size: 7.5 });
      cell(doc, v2, X2 + L2W,      y, V2W,  INFO_H, { size: 8.5 });
      y += INFO_H;
    }

    // ── SUBJECT TABLE ────────────────────────────────────────────────────────
    const widths = [32, 100, 215, 100, CW - 447];
    const headings = ['Sem', 'Subject Code', 'Subject Title', 'Exam Date', 'Time'];
    const SUBHDR_H = 28;
    const SUBROW_H = 30;
    const footerSpace = 65;
    const drawSubjectHeader = () => {
      box(doc, ML, y, CW, SUBHDR_H, '#e8edf3');
      let x = ML;
      for (let i = 0; i < widths.length; i++) {
        if (i) vline(doc, x, y, y + SUBHDR_H);
        fittedCell(doc, headings[i], x, y, widths[i], SUBHDR_H,
          { bold: true, size: 8, minSize: 7, align: 'center' });
        x += widths[i];
      }
      y += SUBHDR_H;
    };
    drawSubjectHeader();

    // Preserve space for signatures and carry every subject onto another page if needed.
    const rowCount = Math.max(data.subjects.length, 12);
    for (let r = 0; r < rowCount; r++) {
      if (y + SUBROW_H + footerSpace > PH - ML) {
        doc.addPage();
        y = ML;
        drawSubjectHeader();
      }
      box(doc, ML, y, CW, SUBROW_H);
      let x = ML;
      for (let i = 0; i < widths.length; i++) {
        if (i) vline(doc, x, y, y + SUBROW_H);
        x += widths[i];
      }
      const subj = data.subjects[r];
      if (subj) {
        const values = [String(subj.semester ?? data.semester), subj.code, subj.name,
          subj.examDate, subj.examTime ?? ''];
        x = ML;
        values.forEach((value, i) => {
          if (i === 2) wrappedCell(doc, value, x, y, widths[i], SUBROW_H, 8.5);
          else fittedCell(doc, value, x, y, widths[i], SUBROW_H,
            { size: i === 1 ? 9 : 8, minSize: 7, align: i === 1 ? 'left' : 'center' });
          x += widths[i];
        });
      }
      y += SUBROW_H;
    }

    // ── FOOTER ───────────────────────────────────────────────────────────────
    const F1W = 145;
    const F2W = 190;
    const F3W = CW - F1W - F2W;
    const FOOT_H = 58;
    const labels = ['Number of Subjects', 'Candidate Signature', 'Authorized Signature'];
    const footerWidths = [F1W, F2W, F3W];
    let fx = ML;
    footerWidths.forEach((width, i) => {
      box(doc, fx, y, width, FOOT_H);
      box(doc, fx, y, width, 22, '#e8edf3');
      fittedCell(doc, labels[i], fx, y, width, 22,
        { bold: true, size: 8.5, align: 'center' });
      fx += width;
    });
    fittedCell(doc, String(data.subjects.length), ML, y + 22, F1W, 36,
      { bold: true, size: 17, align: 'center' });

    // Candidate signature — student name in handwritten style
    const sigAreaX = ML + F1W;
    const sigAreaW = F2W;
    const sigCX = sigAreaX + sigAreaW / 2;
    const sigCY = y + 22 + 16;
    const sigName = data.studentName ?? '';
    let sigSize = 15;
    doc.font('Times-Italic');
    while (sigSize > 8 && doc.fontSize(sigSize).widthOfString(sigName) > sigAreaW - 20) sigSize -= 0.5;
    doc.fontSize(sigSize);
    const sigNameW = doc.widthOfString(sigName);
    doc.save();
    doc.rotate(-6, { origin: [sigCX, sigCY] });
    doc.fillColor('#111111').text(sigName, sigCX - sigNameW / 2, sigCY - sigSize / 2, { lineBreak: false });
    const ulY = sigCY + sigSize / 2 + 2;
    doc.moveTo(sigCX - sigNameW / 2 - 4, ulY)
       .lineTo(sigCX + sigNameW / 2 + 4, ulY)
       .strokeColor('#333333').lineWidth(0.4).stroke();
    doc.restore();

    // Authorized Signature: "Bhargav" letter-by-letter cursive + official circular stamp
    {
      const authX = ML + F1W + F2W;
      const authW = F3W;
      const authCX = authX + authW / 2;
      const authBaseY = y + 40;
      const sx = authCX - 46;   // signature start x
      const sy = authBaseY;      // baseline y

      doc.save();
      doc.lineCap('round').lineJoin('round');

      // B — prominent capital: stem + upper bump + lower bump
      doc.strokeColor('#0a0a1e').lineWidth(0.95)
         .moveTo(sx, sy + 8)
         .lineTo(sx, sy - 10)
         .stroke();
      doc.lineWidth(0.85)
         .moveTo(sx, sy - 10)
         .bezierCurveTo(sx + 9, sy - 14, sx + 16, sy - 6, sx + 9, sy - 2)
         .stroke();
      doc.moveTo(sx + 9, sy - 2)
         .bezierCurveTo(sx + 18, sy + 2, sx + 20, sy + 9, sx + 9, sy + 8)
         .bezierCurveTo(sx + 4, sy + 8, sx, sy + 8, sx, sy + 8)
         .stroke();

      // h — arch rising from B exit
      doc.lineWidth(0.75)
         .moveTo(sx + 9, sy - 2)
         .bezierCurveTo(sx + 16, sy - 12, sx + 22, sy + 5, sx + 28, sy - 1)
         .stroke();

      // a — small oval loop
      doc.moveTo(sx + 28, sy - 1)
         .bezierCurveTo(sx + 31, sy - 7, sx + 37, sy + 5, sx + 40, sy - 2)
         .stroke();

      // r — short hook
      doc.lineWidth(0.7)
         .moveTo(sx + 40, sy - 2)
         .bezierCurveTo(sx + 43, sy - 7, sx + 46, sy + 2, sx + 47, sy - 2)
         .stroke();

      // g — loop descending below baseline
      doc.moveTo(sx + 47, sy - 2)
         .bezierCurveTo(sx + 50, sy - 8, sx + 55, sy + 7, sx + 52, sy + 11)
         .bezierCurveTo(sx + 49, sy + 15, sx + 43, sy + 14, sx + 44, sy + 9)
         .stroke();

      // a — second oval
      doc.lineWidth(0.75)
         .moveTo(sx + 52, sy + 5)
         .bezierCurveTo(sx + 56, sy - 7, sx + 62, sy + 5, sx + 64, sy - 3)
         .stroke();

      // v — final wedge with upward flick
      doc.moveTo(sx + 64, sy - 3)
         .bezierCurveTo(sx + 67, sy - 9, sx + 70, sy + 2, sx + 68, sy + 5)
         .bezierCurveTo(sx + 69, sy + 1, sx + 72, sy - 4, sx + 72, sy - 4)
         .stroke();

      // Underline flourish
      doc.lineWidth(0.6)
         .moveTo(sx - 4, sy + 13)
         .bezierCurveTo(sx + 25, sy + 17, sx + 55, sy + 15, sx + 74, sy + 10)
         .stroke();

      doc.restore();

      // Official circular stamp (semi-transparent, slightly tilted — like a rubber stamp)
      doc.save();
      doc.translate(authCX + 24, authBaseY - 2);
      doc.rotate(-18);
      doc.opacity(0.38);

      const stampR = 17;
      const stampColor = '#0d1b6e';

      doc.circle(0, 0, stampR).strokeColor(stampColor).lineWidth(1.4).stroke();
      doc.circle(0, 0, stampR - 3).strokeColor(stampColor).lineWidth(0.5).stroke();

      // "XYZ UNIVERSITY" arced around the top of the stamp
      const arcText = 'XYZ UNIVERSITY';
      const arcR3 = stampR - 2;
      doc.font('Times-Bold').fontSize(4.5).fillColor(stampColor);
      for (let i = 0; i < arcText.length; i++) {
        const thetaDeg = 193 + (i / (arcText.length - 1)) * 154;
        const thetaRad = (thetaDeg * Math.PI) / 180;
        doc.save();
        doc.translate(arcR3 * Math.cos(thetaRad), arcR3 * Math.sin(thetaRad));
        doc.rotate(thetaDeg + 90);
        doc.text(arcText[i], -1.5, -2.5, { lineBreak: false });
        doc.restore();
      }

      // Centre: "PRINCIPAL"
      doc.font('Times-Bold').fontSize(5).fillColor(stampColor);
      const principalW = doc.widthOfString('PRINCIPAL');
      doc.text('PRINCIPAL', -principalW / 2, -3.5, { lineBreak: false });

      // Thin divider line
      doc.moveTo(-(stampR - 5), 2).lineTo(stampR - 5, 2)
         .strokeColor(stampColor).lineWidth(0.35).stroke();

      // Small decorative dots below
      doc.font('Times-Roman').fontSize(4).fillColor(stampColor);
      const dotsW = doc.widthOfString('* * *');
      doc.text('* * *', -dotsW / 2, 3.5, { lineBreak: false });

      doc.restore();
    }

    y += FOOT_H;

    // ── SYSTEM FOOTER ────────────────────────────────────────────────────────
    doc.font('Helvetica').fontSize(6).fillColor('#aaaaaa')
      .text(
        'This hall ticket is system-generated. Valid only with a matching photo ID.',
        ML, y + 5, { width: CW, align: 'center' },
      );

    doc.end();
  });
}
