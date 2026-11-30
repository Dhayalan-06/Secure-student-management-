/* Generate original 2024/2025 model papers for every subject in the database.
 * Run from backend: node scripts/generate-model-papers.cjs
 */
require('dotenv').config();
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const PDFDocument = require('pdfkit');
const { Client } = require('pg');
const catalog = require('./model-paper-topics.cjs');

const root = path.resolve(__dirname, '../..');
const stageDir = path.join(root, 'tmp', 'model-papers');
const uploadDir = path.join(root, 'backend', 'uploads', 'materials');
const outputDir = path.join(root, 'output');
const years = [2024, 2025];
const page = { width: 595.28, height: 841.89, margin: 29 };
const navy = '#172d49';
const pale = '#e8eef5';
const ink = '#152033';
const universityLogo = path.join(root, 'backend', 'src', 'hallticket', 'assets', 'xyz-logo-128.png');

function shortCode(code) { return code.replace(/^IMP-D\d+-S\d+-/, ''); }
function safe(s) { return String(s).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-|-$/g, ''); }
function contextFor(subject) {
  const contexts = {
    Civil: 'civil infrastructure', CSE: 'computing systems', ECE: 'electronic and communication systems',
    EEE: 'electrical power systems', IT: 'information services', MECH: 'mechanical systems',
  };
  let context = contexts[subject.department] || subject.department;
  if (/^Professional English/.test(subject.name)) {
    context = `${shortCode(subject.code).endsWith('1') ? 'written' : 'spoken'} technical communication in ${subject.department}`;
  }
  return context;
}

function englishQuestions(subject, year) {
  const scenarios = {
    Civil: ['site inspection', 'bridge maintenance'], CSE: ['software release', 'code review'],
    ECE: ['circuit testing', 'network installation'], EEE: ['substation maintenance', 'energy audit'],
    IT: ['service outage', 'database migration'], MECH: ['machine inspection', 'production planning'],
  };
  const [scenario, second] = scenarios[subject.department];
  const spoken = shortCode(subject.code).endsWith('2');
  if (!spoken) {
    return year === 2024 ? {
      short: [
        `Write a suitable subject line for an email about a ${scenario}.`,
        `Give two features of a clear technical paragraph about ${scenario}.`,
        `Rewrite "The reports was submitted yesterday" with correct agreement.`,
        `State two differences between a formal email and a personal message.`,
        `Write two concise instructions for a team carrying out ${second}.`,
        `Give a suitable opening sentence for a report on ${scenario}.`,
        `Replace two vague words in "The thing did not work well" with precise technical terms.`,
        `List two details that belong in the conclusion of a ${second} report.`,
        `Change "The team completed the work" into passive voice.`,
        `State two ways to check the clarity of a written notice to the ${subject.department} team.`,
      ],
      long: [
        `Draft a formal email to a supervisor reporting the outcome of a ${scenario}. Include a subject line, findings, and action requested.`,
        `Write a structured technical paragraph explaining the purpose, steps, and result of ${second}. Use clear transitions.`,
        `Prepare a short incident report on an unexpected problem during ${scenario}. Include background, observations, causes, and recommendations.`,
        `Write step-by-step instructions for a new team member involved in ${second}. Use precise language and an appropriate safety note.`,
        `Draft a professional letter requesting resources for ${scenario}. Explain the need, expected benefits, and timeline.`,
        `Write an executive summary of a proposed ${second} activity, covering its goal, method, expected result, and next action.`,
      ],
    } : {
      short: [
        `Write a polite opening line for a request about ${second}.`,
        `Identify two features of an effective summary of a ${scenario} report.`,
        `Correct the sentence "Each of the devices have been checked."`,
        `State two ways to make a technical email concise.`,
        `Write two headings for a report on ${second}.`,
        `Replace "very big problem" with a more precise expression for a ${scenario} report.`,
        `Give two points to include in an email follow-up after ${scenario}.`,
        `Convert "The engineer inspected the system" into passive voice.`,
        `Write a one-sentence conclusion for a report about ${second}.`,
        `Name two checks before sending a formal note to a ${subject.department} client.`,
      ],
      long: [
        `Write a formal email to a client explaining a delay in ${second}. State the reason, revised timeline, and corrective action.`,
        `Prepare a concise report on a completed ${scenario}, with objective, method, observations, and recommendations.`,
        `Draft a proposal for improving ${second}. Include the problem, proposed steps, expected benefits, and a closing request.`,
        `Write instructions for documenting and communicating a fault found during ${scenario}. Address clarity and audience.`,
        `Compose a professional response to a complaint about ${second}. Acknowledge the concern and propose a resolution.`,
        `Prepare an executive briefing about ${scenario}, highlighting evidence, risk, decision required, and next steps.`,
      ],
    };
  }
  return year === 2024 ? {
    short: [
      `State two ways to open a technical presentation about ${scenario}.`,
      `Write one question that checks audience understanding of ${second}.`,
      `Give two examples of active listening during a ${subject.department} team meeting.`,
      `State two techniques for speaking clearly about ${scenario}.`,
      `Write a polite request for clarification during a discussion of ${second}.`,
      `Identify two non-verbal cues useful in a technical presentation.`,
      `Give two points for the opening of an interview about ${scenario}.`,
      `Write a short verbal summary of a decision on ${second}.`,
      `State two ways to handle a question you cannot answer immediately.`,
      `Suggest one transition between the methods and findings of a ${scenario} presentation.`,
    ],
    long: [
      `Prepare a five-minute presentation outline on ${scenario}. Include an opening, three key points, and a closing recommendation.`,
      `Write a dialogue between a supervisor and engineer resolving a misunderstanding during ${second}. Show active listening.`,
      `Prepare speaking notes for a ${subject.department} team meeting about ${scenario}. Include the agenda, evidence, and decision requested.`,
      `Develop five interview questions and suitable responses for a role involving ${second}. Explain your communication choices.`,
      `Plan a group discussion on improving ${scenario}. Assign viewpoints and describe how the group should reach a conclusion.`,
      `Draft a short oral briefing on a problem in ${second}. Explain how you would respond to two likely audience questions.`,
    ],
  } : {
    short: [
      `Give two ways to engage an audience in a talk about ${second}.`,
      `Write a follow-up question after a colleague reports a problem in ${scenario}.`,
      `State two signs that a speaker has understood feedback correctly.`,
      `Give one example of respectful disagreement in a ${subject.department} meeting.`,
      `List two points to prepare before explaining ${second} orally.`,
      `Write a brief introduction for a discussion about ${scenario}.`,
      `Name two methods for controlling speaking pace in a technical briefing.`,
      `Give a suitable response to an unclear question about ${second}.`,
      `State two features of useful meeting minutes for a ${scenario} meeting.`,
      `Write a closing sentence for a presentation on ${second}.`,
    ],
    long: [
      `Develop an oral presentation plan for ${second}, with audience analysis, key points, visual aids, and a closing message.`,
      `Write a role-play conversation in which two team members resolve conflicting information about ${scenario}.`,
      `Prepare an interview briefing for a ${subject.department} role involving ${second}. Include questions and model responses.`,
      `Plan a technical meeting to decide how to improve ${scenario}. Include opening remarks, discussion prompts, and a decision summary.`,
      `Draft a spoken explanation of a failure during ${second} for a non-specialist audience, followed by responses to likely questions.`,
      `Create a group discussion outline on the risks and benefits of ${scenario}, including how participants should reach agreement.`,
    ],
  };
}

const humanities = new Set([
  'Administrative Theories','Agriculture Entrepreneurship Development','Heritage of Tamils',
  'Human Resource Management','Human Resource Management for Entrepreneurs','Human Values and Ethics',
  'Industrial Management','Knowledge Management','Management Science','Principles of Management',
  'Principles of Public Administration','Tamils and Technology','Total Quality Management',
  'Holistic Nutrition','Food Safety and Quality Regulations',
]);

function makeQuestions(subject, year) {
  if (/^Professional English/.test(subject.name)) {
    const paper = englishQuestions(subject, year);
    const scope = q => `In ${subject.name} for ${subject.department}, ${q.charAt(0).toLowerCase()}${q.slice(1)}`;
    return { short: paper.short.map(scope), long: paper.long.map(scope) };
  }
  const t = catalog[subject.name];
  if (!t || t.length !== 8) throw new Error(`No complete topic map for ${subject.name}`);
  const c = contextFor(subject);
  const offset = year === 2024 ? 0 : 3;
  const v = (n) => t[(n + offset) % t.length];
  const context = ` Use an example from ${c}.`;
  const short = year === 2024 ? [
    `Define ${v(0)} and state its main purpose.`,
    `State two key features of ${v(1)}.`,
    `Identify two applications of ${v(2)}.`,
    `What is meant by ${v(3)}?`,
    `List two factors that influence ${v(4)}.`,
    `State one difference between ${v(5)} and ${v(6)}.`,
    `Give two examples involving ${v(7)}.`,
    `Mention one benefit and one limitation of ${v(0)}.`,
    `What information is needed to evaluate ${v(2)}?`,
    `State one practical challenge in using ${v(4)}.`,
  ] : [
    `Explain the meaning of ${v(0)} in two sentences.`,
    `Name two important elements of ${v(1)}.`,
    `How can ${v(2)} be applied in practice? Give two points.`,
    `State two assumptions associated with ${v(3)}.`,
    `Identify a suitable measure for assessing ${v(4)}.`,
    `Give one similarity and one difference between ${v(5)} and ${v(6)}.`,
    `List two steps involved in ${v(7)}.`,
    `What is one advantage of ${v(0)} and when does it matter?`,
    `Name two sources of error or risk in ${v(2)}.`,
    `Suggest one improvement to a process involving ${v(4)}.`,
  ];
  const long = year === 2024 ? [
    `Explain the principles and main stages of ${v(0)}. Illustrate your answer with a suitable example from ${c}.`,
    `Describe ${v(1)} and ${v(2)} separately. Discuss the conditions in which each is useful.`,
    `Develop a step-by-step approach to ${v(3)}. Include a diagram, example, or structured explanation as appropriate.`,
    `Analyze a realistic problem involving ${v(4)} in ${c}. Explain your assumptions and justify your proposed solution.`,
    `Discuss the benefits, limitations, and practical considerations of ${v(5)} and ${v(6)}.`,
    `Propose a method that uses ${v(7)} in ${c}. Explain how you would check the quality of the result.`,
  ] : [
    `Examine the underlying ideas of ${v(0)} and show how they guide a practical decision in ${c}.`,
    `Explain the procedure for ${v(1)}. Discuss possible sources of error and ways to reduce them.`,
    `Use a clear example to show how ${v(2)} can be applied. State the assumptions and interpret the outcome.`,
    `Compare two approaches to ${v(3)} and recommend one for a situation in ${c}, with reasons.`,
    `Describe the design or analysis of ${v(4)}. Explain the tests or criteria you would use to verify it.`,
    `Critically discuss the interaction of ${v(5)}, ${v(6)}, and ${v(7)} in a subject-relevant application.`,
  ];
  // When a course title appears in several departments, the context also makes
  // its short questions department-specific, including same-name English rows.
  if (humanities.has(subject.name)) {
    const hs = year === 2024 ? [
      `Define ${v(0)} and give one relevant example.`,
      `State two features of ${v(1)}.`,
      `Why is ${v(2)} significant? Give two points.`,
      `Identify two sources or examples relating to ${v(3)}.`,
      `State one difference between ${v(4)} and ${v(5)}.`,
      `Give two reasons for studying ${v(6)}.`,
      `Mention two challenges associated with ${v(7)}.`,
      `State one benefit and one limitation of ${v(0)}.`,
      `Give two ways to preserve or improve ${v(2)}.`,
      `What evidence would help assess ${v(4)}?`,
    ] : [
      `Explain the meaning of ${v(0)} with an example.`,
      `Name two important elements of ${v(1)}.`,
      `How does ${v(2)} affect people or institutions? Give two points.`,
      `State two reasons why ${v(3)} developed or is used.`,
      `Identify two ways to evaluate ${v(4)}.`,
      `Give one similarity and one difference between ${v(5)} and ${v(6)}.`,
      `List two measures that support ${v(7)}.`,
      `What is one advantage of ${v(0)}?`,
      `Name two concerns related to ${v(2)}.`,
      `Suggest one practical improvement involving ${v(4)}.`,
    ];
    const hl = year === 2024 ? [
      `Discuss the background and significance of ${v(0)}. Support your answer with examples relevant to ${c}.`,
      `Explain ${v(1)} and ${v(2)} separately, then discuss their influence on current practice.`,
      `Examine how ${v(3)} has changed over time or across settings. Give reasons and examples.`,
      `Analyze a case involving ${v(4)} in ${c} and propose a justified response.`,
      `Discuss the benefits, limitations, and wider implications of ${v(5)} and ${v(6)}.`,
      `Evaluate the role of ${v(7)} in ${c}. Suggest practical steps for improvement.`,
    ] : [
      `Explain the main ideas behind ${v(0)} and evaluate their relevance to ${c}.`,
      `Analyze the causes and consequences of a challenge involving ${v(1)}.`,
      `Use examples to discuss the relationship between ${v(2)} and ${v(3)}.`,
      `Compare two approaches to ${v(4)} and defend the more suitable one for ${c}.`,
      `Discuss how ${v(5)} may be studied or evaluated, including limitations of the evidence.`,
      `Critically examine ${v(6)} and ${v(7)} and propose a balanced course of action.`,
    ];
    return { short: hs.map(q => `${q} Consider ${c}.`),
      long: hl.map(q => q.includes(c) ? q : `${q} Relate your answer to ${c}.`) };
  }
  return {
    short: short.map(q => q + context),
    long: long.map(q => q.includes(c) ? q : `${q} Relate your answer to ${c}.`),
  };
}

function line(doc, x1, y1, x2, y2, width = 0.7, color = navy) {
  doc.moveTo(x1, y1).lineTo(x2, y2).lineWidth(width).strokeColor(color).stroke();
}
function rect(doc, x, y, w, h, fill) {
  if (fill) doc.rect(x, y, w, h).fillColor(fill).fill();
  doc.rect(x, y, w, h).lineWidth(0.7).strokeColor(navy).stroke();
}
function centered(doc, text, x, y, w, font, size, color = ink) {
  doc.font(font).fontSize(size).fillColor(color).text(text, x, y, { width: w, align: 'center', lineBreak: false });
}
function fitText(doc, text, x, y, w, h, preferred = 9.2, min = 7.5) {
  let size = preferred;
  doc.font('Helvetica');
  while (size > min && doc.fontSize(size).heightOfString(text, { width: w - 12 }) > h - 6) size -= 0.2;
  doc.save();
  doc.rect(x + 2, y + 2, w - 4, h - 4).clip();
  const height = doc.fontSize(size).heightOfString(text, { width: w - 12 });
  doc.fillColor(ink).text(text, x + 6, y + Math.max(3, (h - height) / 2),
    { width: w - 12, lineGap: 0 });
  doc.restore();
}
function row(doc, number, question, marks, y, h) {
  const x = page.margin + 6;
  const w = page.width - 2 * x;
  const qnW = 40;
  const markW = 46;
  rect(doc, x, y, w, h);
  line(doc, x + qnW, y, x + qnW, y + h);
  line(doc, x + w - markW, y, x + w - markW, y + h);
  centered(doc, String(number), x, y + (h - 10) / 2, qnW, 'Helvetica-Bold', 9);
  fitText(doc, question, x + qnW, y, w - qnW - markW, h, h < 30 ? 8.5 : 9.2);
  centered(doc, String(marks), x + w - markW, y + (h - 10) / 2, markW, 'Helvetica-Bold', 9);
}
function section(doc, title, subtitle, y) {
  const x = page.margin + 6;
  const w = page.width - 2 * x;
  rect(doc, x, y, w, 27, navy);
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#ffffff')
    .text(title, x + 9, y + 7, { width: 240, lineBreak: false });
  doc.font('Helvetica').fontSize(8.5).fillColor('#ffffff')
    .text(subtitle, x + 248, y + 8, { width: w - 258, align: 'right', lineBreak: false });
  return y + 27;
}

async function renderPaper(subject, year, questions, target) {
  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, info: {
      Title: `XYZ University ${year} Practice Question Paper - ${subject.name}`,
      Subject: `${subject.department} Semester ${subject.semester} - ${subject.code}`,
      Author: 'XYZ University Practice Paper Generator',
    }});
    const out = fs.createWriteStream(target);
    doc.pipe(out);
    out.on('finish', resolve);
    out.on('error', reject);
    doc.on('error', reject);
    const x = page.margin;
    const w = page.width - 2 * x;
    rect(doc, x, x, w, page.height - 2 * x);
    rect(doc, x + 4, x + 4, w - 8, page.height - 2 * x - 8);

    // Use the same university emblem as the hall-ticket renderer.
    rect(doc, x + 6, 37, w - 12, 86);
    const sealX = x + 42;
    const sealY = 78;
    doc.image(universityLogo, sealX - 26, sealY - 26, { width: 52, height: 52 });
    centered(doc, 'XYZ UNIVERSITY', x + 80, 48, w - 100, 'Times-Bold', 18, navy);
    centered(doc, `PRACTICE QUESTION PAPER - ${year}`, x + 80, 74, w - 100, 'Helvetica-Bold', 11, navy);
    centered(doc, 'Undergraduate Degree Examination', x + 80, 95, w - 100, 'Helvetica', 9);

    const gridX = x + 6;
    const gridW = w - 12;
    let y = 123;
    rect(doc, gridX, y, gridW, 57);
    line(doc, gridX, y + 28.5, gridX + gridW, y + 28.5);
    line(doc, gridX + gridW * 0.57, y, gridX + gridW * 0.57, y + 57);
    fitText(doc, `Subject: ${subject.name}`, gridX, y, gridW * 0.57, 28.5, 9.2, 8);
    fitText(doc, `Code: ${shortCode(subject.code)}`, gridX + gridW * 0.57, y, gridW * 0.43, 28.5, 9.2, 8);
    fitText(doc, `Department: ${subject.department}     Semester: ${subject.semester}`, gridX, y + 28.5, gridW * 0.57, 28.5, 9.2, 8);
    fitText(doc, 'Time: 3 Hours     Maximum: 80 Marks', gridX + gridW * 0.57, y + 28.5, gridW * 0.43, 28.5, 8.5, 7.5);

    y = 185;
    doc.font('Helvetica').fontSize(8).fillColor(ink)
      .text('Answer all questions. Draw neat diagrams wherever appropriate.', gridX + 5, y, { width: gridW - 10 });
    y = section(doc, 'SECTION A', '10 questions x 2 marks = 20 marks', 205);
    questions.short.forEach((q, i) => { row(doc, i + 1, q, 2, y, 25); y += 25; });
    y = section(doc, 'SECTION B', '6 questions x 10 marks = 60 marks', y + 7);
    questions.long.forEach((q, i) => { row(doc, i + 11, q, 10, y, 46); y += 46; });
    const footerY = 799;
    line(doc, gridX, footerY, gridX + gridW, footerY);
    centered(doc, 'Original practice paper | Not a past examination paper', gridX, footerY + 5,
      gridW, 'Helvetica-Oblique', 7.3, '#516174');
    if (y > footerY - 5) throw new Error(`Paper exceeds page: ${subject.code} ${year} (${y})`);
    doc.end();
  });
}

function csvCell(value) { return `"${String(value ?? '').replace(/"/g, '""')}"`; }

function parseCsvLine(line) {
  const fields = [];
  let value = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"' && quoted && line[i + 1] === '"') { value += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { fields.push(value); value = ''; }
    else value += char;
  }
  fields.push(value);
  if (quoted) throw new Error('Malformed manifest CSV');
  return fields;
}

async function refreshPdfsOffline(previewOnly = false) {
  const manifestPath = path.join(outputDir, 'model-papers-manifest.csv');
  const lines = (await fsp.readFile(manifestPath, 'utf8')).trim().split(/\r?\n/);
  const header = parseCsvLine(lines.shift());
  const expected = ['subject_id','department','semester','code','subject','year','filename','question_count'];
  if (header.join(',') !== expected.join(',')) throw new Error('Unexpected manifest columns');
  const papers = lines.map(line => {
    const row = Object.fromEntries(header.map((key, i) => [key, parseCsvLine(line)[i]]));
    return { ...row, name: row.subject, semester: Number(row.semester), year: Number(row.year) };
  });
  if (papers.length !== 526 || new Set(papers.map(p => p.filename)).size !== 526) {
    throw new Error('Expected 526 unique paper filenames in the manifest');
  }
  const selected = previewOnly ? papers.slice(0, 1) : papers;
  const updatedDir = path.join(root, 'tmp', 'model-papers-updated');
  await fsp.mkdir(updatedDir, { recursive: true });
  for (const paper of selected) {
    if (path.basename(paper.filename) !== paper.filename || !paper.filename.endsWith('.pdf')) {
      throw new Error(`Unsafe filename in manifest: ${paper.filename}`);
    }
    if (!fs.existsSync(path.join(uploadDir, paper.filename))) {
      throw new Error(`Current uploaded paper missing: ${paper.filename}`);
    }
    await renderPaper(paper, paper.year, makeQuestions(paper, paper.year), path.join(updatedDir, paper.filename));
  }
  if (previewOnly) {
    console.log(JSON.stringify({ preview: path.join(updatedDir, selected[0].filename) }));
    return;
  }
  const backupDir = path.join(root, 'tmp', 'model-papers-before-logo-update');
  await fsp.mkdir(backupDir, { recursive: true });
  for (const paper of papers) {
    await fsp.copyFile(path.join(uploadDir, paper.filename), path.join(backupDir, paper.filename));
    await fsp.copyFile(path.join(updatedDir, paper.filename), path.join(uploadDir, paper.filename));
  }
  console.log(JSON.stringify({ refreshed: papers.length, backupDir, uploadDir }));
}

async function main() {
  if (process.argv.includes('--preview-pdf-offline')) return refreshPdfsOffline(true);
  if (process.argv.includes('--refresh-pdfs-offline')) return refreshPdfsOffline(false);
  const client = new Client({
    host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE || 'student_management',
  });
  await client.connect();
  try {
    const { rows: subjects } = await client.query(`
      SELECT s.id, s.name, s.code, s.semester, d.name AS department
      FROM subjects s JOIN departments d ON d.id = s.department_id
      ORDER BY d.id, s.semester, s.code`);
    if (subjects.length !== 263) throw new Error(`Expected 263 subjects, found ${subjects.length}; audit scope before continuing`);
    const { rows: existing } = await client.query(`
      SELECT subject_id, paper_label FROM course_materials
      WHERE material_type = 'model' AND paper_label IN ('2024', '2025')`);
    const refresh = process.argv.includes('--refresh-existing');
    if (existing.length && (!refresh || existing.length !== 526)) {
      throw new Error(`${existing.length} model papers already have 2024/2025 labels; stopped to avoid duplicate records`);
    }
    await fsp.mkdir(stageDir, { recursive: true });
    await fsp.mkdir(uploadDir, { recursive: true });
    await fsp.mkdir(outputDir, { recursive: true });
    const manifest = [];
    const uniqueQuestions = new Set();
    for (const subject of subjects) {
      for (const year of years) {
        const questions = makeQuestions(subject, year);
        for (const section of [questions.short, questions.long]) {
          for (let i = 0; i < section.length; i++) {
            let question = section[i];
            let key = question.toLowerCase().replace(/\s+/g, ' ').trim();
            if (uniqueQuestions.has(key)) {
              question = `In ${subject.name}, ${question.charAt(0).toLowerCase()}${question.slice(1)}`;
              key = question.toLowerCase().replace(/\s+/g, ' ').trim();
              if (uniqueQuestions.has(key)) throw new Error(`Repeated course-specific question in ${subject.code} ${year}`);
              section[i] = question;
            }
            uniqueQuestions.add(key);
          }
        }
        const filename = `XYZ_${safe(subject.department)}_S${subject.semester}_${safe(shortCode(subject.code))}_Model_${year}.pdf`;
        const stagedPath = path.join(stageDir, filename);
        if (process.argv.includes('--publish-staged')) {
          const stat = await fsp.stat(stagedPath);
          if (stat.size < 1000) throw new Error(`Staged PDF is too small: ${stagedPath}`);
        } else if (!process.argv.includes('--audit-only')) {
          await renderPaper(subject, year, questions, stagedPath);
        }
        manifest.push({ ...subject, year, filename, stagedPath, filePath: path.join(uploadDir, filename),
          title: `${subject.name} - ${year} Model Paper`, questions });
      }
    }
    if (manifest.length !== 526 || uniqueQuestions.size !== 8416) {
      throw new Error(`Incomplete generation: ${manifest.length} papers, ${uniqueQuestions.size} unique questions`);
    }
    if (process.argv.includes('--dry-run') || process.argv.includes('--audit-only')) {
      console.log(JSON.stringify({ dryRun: true, subjects: subjects.length,
        papers: manifest.length, uniqueQuestions: uniqueQuestions.size, stageDir }));
      return;
    }
    if (refresh) {
      for (const paper of manifest) await fsp.copyFile(paper.stagedPath, paper.filePath);
      console.log(JSON.stringify({ refreshed: manifest.length, uniqueQuestions: uniqueQuestions.size,
        uploads: uploadDir }));
      return;
    }
    const moved = [];
    try {
      await client.query('BEGIN');
      for (const paper of manifest) {
        if (fs.existsSync(paper.filePath)) throw new Error(`Target file exists: ${paper.filePath}`);
        await fsp.rename(paper.stagedPath, paper.filePath);
        moved.push(paper.filePath);
        await client.query(`INSERT INTO course_materials
          (subject_id, material_type, title, paper_label, file_path, original_filename)
          VALUES ($1, 'model', $2, $3, $4, $5)`,
          [paper.id, paper.title, String(paper.year), paper.filePath, paper.filename]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      await Promise.all(moved.map(file => fsp.unlink(file).catch(() => {})));
      throw error;
    }
    const header = ['subject_id','department','semester','code','subject','year','filename','question_count'];
    const csv = [header.join(','), ...manifest.map(p =>
      [p.id,p.department,p.semester,p.code,p.name,p.year,p.filename,16].map(csvCell).join(','))].join('\r\n') + '\r\n';
    await fsp.writeFile(path.join(outputDir, 'model-papers-manifest.csv'), csv, 'utf8');
    console.log(JSON.stringify({ subjects: subjects.length, papers: manifest.length,
      uniqueQuestions: uniqueQuestions.size, uploads: uploadDir,
      manifest: path.join(outputDir, 'model-papers-manifest.csv') }));
  } finally {
    await client.end();
  }
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
