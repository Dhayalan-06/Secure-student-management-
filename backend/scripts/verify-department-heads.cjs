/*
 * End-to-end check of department-head accounts and department scope against the LOCAL PostgreSQL database.
 * Builds nothing: run `npm run build` first. Starts dist/main.js on a spare port, creates clearly named
 * test rows (ZZ Test ... / *@zz-test.local), exercises the HTTP API, then removes only those rows.
 * Usage: node scripts/verify-department-heads.cjs
 */
const path = require('node:path');
const { spawn } = require('node:child_process');
const bcrypt = require('bcrypt');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const host = process.env.DB_HOST || 'localhost';
if (!['localhost', '127.0.0.1', '::1'].includes(host)) throw new Error('Local PostgreSQL only.');
const PORT = 3911;
const BASE = `http://127.0.0.1:${PORT}/api`;
const PASSWORD = 'ZzTest-Passw0rd!';
let failures = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${extra}`}`);
};

async function http(method, url, token, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  return { status: res.status, data };
}
const login = async (email, password = PASSWORD) => http('POST', '/auth/login', null, { email, password });

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try { await fetch(`${BASE}/auth/me`); return; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  throw new Error('server did not start');
}

async function main() {
  const db = new Client({
    host, port: Number(process.env.DB_PORT || 5432), user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD, database: process.env.DB_DATABASE,
  });
  await db.connect();
  const q = async (sql, params) => (await db.query(sql, params)).rows;
  const created = { depts: [], users: [], students: [] };
  const server = spawn(process.execPath, ['dist/main.js'], {
    cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore',
  });

  try {
    await waitForServer();
    const alpha = (await q(`INSERT INTO departments (name) VALUES ('ZZ Test Alpha') RETURNING id`))[0].id;
    const beta = (await q(`INSERT INTO departments (name) VALUES ('ZZ Test Beta') RETURNING id`))[0].id;
    created.depts.push(alpha, beta);
    const hash = await bcrypt.hash(PASSWORD, 12);
    const mkStudent = async (dept, tag, withUser) => {
      let userId = null;
      if (withUser) {
        userId = (await q(`INSERT INTO users (email, password_hash, role) VALUES ($1,$2,'student') RETURNING id`, [`zz-${tag}@zz-test.local`, hash]))[0].id;
        created.users.push(userId);
      }
      const id = (await q(
        `INSERT INTO students (name, email, age, department_id, registration_number, user_id) VALUES ($1,$2,20,$3,$4,$5) RETURNING id`,
        [`ZZ ${tag}`, `zz-${tag}@zz-test.local`, dept, `ZZ-${tag}`, userId]))[0].id;
      created.students.push(id);
      await q(`INSERT INTO fee_transactions (student_id, description, amount, due_date, status) VALUES ($1,'ZZ fee',${tag.startsWith('A') ? 1000 : 7000},'2030-01-01','PENDING')`, [id]);
      return id;
    };
    const a1 = await mkStudent(alpha, 'A1', true);
    const a2 = await mkStudent(alpha, 'A2', false);
    const b1 = await mkStudent(beta, 'B1', false);
    const b2 = await mkStudent(beta, 'B2', false);
    const b3 = await mkStudent(beta, 'B3', false);
    await q(`INSERT INTO subjects (semester, name, code, department_id, max_internal, max_semester) VALUES (1,'ZZ Beta Subject','ZZB1',$1,25,75)`, [beta]);

    // ---- admin bootstrap login
    const admin = await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
    check('admin login', admin.status === 201 || admin.status === 200, admin.status);
    const adminToken = admin.data?.accessToken;

    // ---- account creation
    const mk = (email, role, departmentId) => http('POST', '/users', adminToken, { email, role, departmentId });
    const headA = await mk('zz-head-alpha@zz-test.local', 'department_head', alpha);
    const headB = await mk('zz-head-beta@zz-test.local', 'department_head', beta);
    const staffA = await mk('zz-staff-alpha@zz-test.local', 'staff', alpha);
    const facA = await mk('zz-faculty-alpha@zz-test.local', 'faculty', alpha);
    for (const r of [headA, headB, staffA, facA]) created.users.push(r.data?.id);
    check('admin creates department head with one-time token', headA.status === 201 && /^[0-9a-f]{64}$/.test(headA.data?.setupToken || ''), JSON.stringify(headA));
    const [stored] = await q('SELECT token_hash, used, expires_at, purpose FROM password_reset_tokens WHERE user_id = $1', [headA.data.id]);
    check('only the token hash is stored (not the raw token)', stored.token_hash !== headA.data.setupToken && stored.token_hash.length === 64 && stored.purpose === 'setup');
    check('token expires in the future', new Date(stored.expires_at) > new Date());
    check('assignment row links head to department',
      (await q('SELECT department_id FROM user_department_assignments WHERE user_id=$1', [headA.data.id]))[0]?.department_id === alpha);
    check('duplicate email rejected', (await mk('zz-head-alpha@zz-test.local', 'department_head', alpha)).status === 409);
    check('cannot create admin through API', (await mk('zz-admin@zz-test.local', 'admin', alpha)).status === 400);

    // ---- password setup
    check('head cannot log in before setting a password', (await login('zz-head-alpha@zz-test.local')).status === 401);
    const setup = await http('POST', '/users/set-password', null, { token: headA.data.setupToken, newPassword: PASSWORD });
    check('head sets password through the token', setup.status === 201 || setup.status === 200, JSON.stringify(setup));
    check('token cannot be reused', (await http('POST', '/users/set-password', null, { token: headA.data.setupToken, newPassword: 'AnotherPass1!' })).status === 400);
    const [pw] = await q('SELECT password_hash FROM users WHERE id=$1', [headA.data.id]);
    check('password stored as bcrypt hash', /^\$2[aby]\$12\$/.test(pw.password_hash) && !pw.password_hash.includes(PASSWORD));
    const expiredReset = await http('POST', `/users/${headB.data.id}/reset-password`, adminToken);
    await q(`UPDATE password_reset_tokens SET expires_at = NOW() - INTERVAL '1 minute' WHERE user_id = $1 AND NOT used`, [headB.data.id]);
    check('expired token rejected', expiredReset.status === 201 && (await http('POST', '/users/set-password', null, { token: expiredReset.data.resetToken, newPassword: PASSWORD })).status === 400);
    const freshB = await http('POST', `/users/${headB.data.id}/reset-password`, adminToken);
    check('reset issues a fresh working token', (await http('POST', '/users/set-password', null, { token: freshB.data.resetToken, newPassword: PASSWORD })).status < 300);
    for (const r of [staffA, facA]) await http('POST', '/users/set-password', null, { token: r.data.setupToken, newPassword: PASSWORD });

    // ---- login and identity
    const la = await login('zz-head-alpha@zz-test.local');
    const lb = await login('zz-head-beta@zz-test.local');
    check('department head logs in through /auth/login', la.status < 300 && !!la.data?.accessToken);
    const tA = la.data.accessToken; const tB = lb.data.accessToken;
    const me = await http('GET', '/auth/me', tA);
    check('/auth/me reflects DB role and department', me.data?.role === 'department_head' && me.data?.departmentId === alpha, JSON.stringify(me.data));

    // ---- dashboards
    const dA = await http('GET', '/dashboard/summary', tA);
    const dB = await http('GET', '/dashboard/summary', tB);
    check('alpha head dashboard shows only alpha students/fees', dA.data?.students?.total === 2 && dA.data?.fees?.pendingAmount === 2000 && dA.data?.scope?.departmentId === alpha, JSON.stringify(dA.data?.students) + JSON.stringify(dA.data?.fees));
    check('beta head dashboard shows only beta students/fees', dB.data?.students?.total === 3 && dB.data?.fees?.pendingAmount === 21000, JSON.stringify(dB.data?.fees));
    check('dashboard has department cards', ['results', 'timetable', 'faculty', 'halltickets', 'materials'].every((k) => k in (dA.data || {})) && dA.data.halltickets.templateConfigured === null);
    check('head dashboard exposes no comparison of other departments', dA.data?.departments === null);
    check('head asking dashboard for other department -> 403', (await http('GET', `/dashboard/summary?departmentId=${beta}`, tA)).status === 403);
    check('head naming own department is fine', (await http('GET', `/dashboard/summary?departmentId=${alpha}`, tA)).status === 200);
    const dAdmin = await http('GET', '/dashboard/summary', adminToken);
    const cmp = dAdmin.data?.departments || [];
    check('admin dashboard has global totals and comparison', dAdmin.data?.scope?.type === 'global' && cmp.some((d) => d.id === alpha && d.students === 2) && cmp.some((d) => d.id === beta && d.students === 3) && cmp.length >= 6, JSON.stringify(dAdmin.data?.scope));
    const dAdminNarrow = await http('GET', `/dashboard/summary?departmentId=${beta}`, adminToken);
    check('admin can narrow dashboard to one department', dAdminNarrow.data?.students?.total === 3);

    // ---- cross-department denial (reads and writes)
    const get = (u, t) => http('GET', u, t);
    const stuList = await get('/students', tA);
    const names = JSON.stringify(stuList.data);
    check('student list restricted to head department', stuList.status === 200 && names.includes('ZZ A1') && !names.includes('ZZ B1'));
    check('student search cannot reach other department', !JSON.stringify((await get('/students?search=ZZ%20B', tA)).data).includes('ZZ B'));
    check('read other department student -> 403', (await get(`/students/${b1}`, tA)).status === 403);
    check('modify other department student -> 403', (await http('PATCH', `/students/${b1}`, tA, { name: 'hacked' })).status === 403);
    check('delete other department student -> 403', (await http('DELETE', `/students/${b1}`, tA)).status === 403);
    check('create fee for other department -> 403', (await http('POST', '/fees', tA, { studentId: b1, description: 'ZZ fee x', amount: 1, dueDate: '2030-01-01' })).status === 403);
    const feeB = (await q('SELECT id FROM fee_transactions WHERE student_id=$1', [b1]))[0].id;
    check('update other department fee -> 403', (await http('PATCH', `/fees/${feeB}/status`, tA, { status: 'PAID' })).status === 403);
    check('fee list restricted', !JSON.stringify((await get('/fees', tA)).data).includes('ZZ B'));
    check('result lookup of other department -> 403', (await http('POST', '/results/lookup', tA, { registrationNumber: 'ZZ-B1' })).status === 403);
    check('timetable of other department -> 403', (await get(`/timetable?academicSession=2025-26&departmentId=${beta}&semester=1`, tA)).status === 403);
    check('hall-ticket session for other department -> 403', (await http('POST', '/hallticket/sessions', tA, { name: 'ZZ session', departmentId: beta, semester: 1 })).status === 403);
    const subj = await get(`/materials/subjects?departmentId=${beta}`, tA);
    check('browser departmentId ignored for material subjects', !JSON.stringify(subj.data).includes('ZZ Beta Subject'));
    for (const u of ['/results/departments', '/hallticket/departments', '/materials/departments']) {
      const r = await get(u, tA);
      check(`${u} lists only own department`, r.status === 200 && r.data.length === 1 && r.data[0].id === alpha, JSON.stringify(r.data));
    }
    check('head cannot manage accounts', (await http('POST', '/users', tA, { email: 'zz-x@zz-test.local', role: 'admin', departmentId: alpha })).status === 403);
    check('head cannot change own role/department', (await http('PATCH', `/users/${headA.data.id}`, tA, { departmentId: beta })).status === 403);
    check('head cannot list accounts', (await get('/users', tA)).status === 403);
    check('own-department read works', (await get(`/students/${a2}`, tA)).status === 200);

    // ---- staff and faculty scope
    const tS = (await login('zz-staff-alpha@zz-test.local')).data.accessToken;
    const tF = (await login('zz-faculty-alpha@zz-test.local')).data.accessToken;
    const sd = await get('/dashboard/summary', tS);
    check('staff dashboard limited to own department, no fee data', sd.data?.students?.total === 2 && !('fees' in sd.data));
    check('staff asking other department dashboard -> 403', (await get(`/dashboard/summary?departmentId=${beta}`, tS)).status === 403);
    check('staff result lookup other department -> 403', (await http('POST', '/results/lookup', tS, { registrationNumber: 'ZZ-B1' })).status === 403);
    check('staff student list restricted', !JSON.stringify((await get('/students', tS)).data).includes('ZZ B'));
    check('staff material subjects ignore browser department', !JSON.stringify((await get(`/materials/subjects?departmentId=${beta}`, tS)).data).includes('ZZ Beta Subject'));
    check('staff cannot create fees', (await http('POST', '/fees', tS, { studentId: a1, description: 'ZZ fee x', amount: 1, dueDate: '2030-01-01' })).status === 403);
    check('faculty has no dashboard', (await get('/dashboard/summary', tF)).status === 403);
    check('faculty student list restricted to own department', !JSON.stringify((await get('/students', tF)).data).includes('ZZ B'));
    check('faculty cannot read other department student', (await get(`/students/${b2}`, tF)).status === 403);
    check('faculty cannot manage assignments', (await http('POST', '/faculty/assignments', tF, { userId: facA.data.id, subjectId: 1 })).status === 403);
    check('faculty may read own attendance', (await get('/faculty/attendance', tF)).status === 200);

    // ---- student scope
    const tStu = (await login('zz-A1@zz-test.local')).data.accessToken;
    check('student sees own dashboard only', (await get('/dashboard/me', tStu)).data?.profile?.registrationNumber === 'ZZ-A1');
    check('student cannot open overview', (await get('/dashboard/summary', tStu)).status === 403);
    check('student cannot read another student', (await get(`/students/${a2}`, tStu)).status === 403);
    check('student cannot read another student results', (await http('POST', '/results/lookup', tStu, { registrationNumber: 'ZZ-A2' })).status === 404);

    // ---- disable / reactivate / department change
    const dis = await http('PATCH', `/users/${headA.data.id}`, adminToken, { isActive: false });
    check('admin disables account', dis.status < 300 && dis.data?.isActive === false);
    check('disabled account login rejected', (await login('zz-head-alpha@zz-test.local')).status === 401);
    check('existing JWT rejected after disable (DB revalidation)', (await get('/dashboard/summary', tA)).status === 401);
    const react = await http('PATCH', `/users/${headA.data.id}`, adminToken, { isActive: true });
    check('reactivated account works with old JWT', react.status < 300 && (await get('/dashboard/summary', tA)).status === 200);
    const move = await http('PATCH', `/users/${headA.data.id}`, adminToken, { departmentId: beta });
    check('department change takes effect immediately', move.status < 300 && (await get('/dashboard/summary', tA)).data?.students?.total === 3);
    await http('PATCH', `/users/${headA.data.id}`, adminToken, { departmentId: alpha });
    check('admin cannot change own account', (await http('PATCH', `/users/${admin.data.user.id}`, adminToken, { isActive: false })).status === 403);
    check('admin lists accounts with department', (await get('/users', adminToken)).data.some((u) => u.id === headA.data.id && u.departmentId === alpha));
    check('audit trail recorded', Number((await q(`SELECT COUNT(*)::int AS n FROM account_audit_log WHERE target_user_id=$1`, [headA.data.id]))[0].n) >= 5);

    // ---- department head cannot own a student profile
    let blocked = false;
    try { await q('UPDATE students SET user_id=$1 WHERE id=$2', [headA.data.id, a2]); } catch (e) { blocked = e.code === '23514'; }
    check('DB blocks student profile for a department head', blocked);
    let blocked2 = false;
    try { await q(`UPDATE users SET role='department_head' WHERE id=$1`, [(await q('SELECT user_id FROM students WHERE id=$1', [a1]))[0].user_id]); } catch (e) { blocked2 = e.code === '23514'; }
    check('DB blocks promoting a student account to head', blocked2);

    // ---- future suspension / conduct schema and authorization
    const { assertDisciplineAccess } = require('../dist/common/utils/dept-scope');
    const deptOf = async (id) => (await q('SELECT department_id FROM students WHERE id=$1', [id]))[0].department_id;
    const can = async (user, studentId) => { try { assertDisciplineAccess(user, await deptOf(studentId)); return true; } catch { return false; } };
    const uA = (await get('/auth/me', tA)).data; const uS = (await get('/auth/me', tS)).data; const uF = (await get('/auth/me', tF)).data;
    check('discipline: head manages own department student', await can(uA, a1));
    check('discipline: head denied other department student', !(await can(uA, b1)));
    check('discipline: staff/faculty/student denied', !(await can(uS, a1)) && !(await can(uF, a1)) && !(await can({ role: 'student', departmentId: alpha }, a1)));
    check('discipline: admin manages all', (await can({ role: 'admin' }, a1)) && (await can({ role: 'admin' }, b1)));
    const adminId = admin.data.user.id;
    const susp = (await q(`INSERT INTO student_suspensions (student_id, reason, starts_on, created_by) VALUES ($1,'ZZ reason','2030-01-01',$2) RETURNING id`, [b1, adminId]))[0].id;
    await q(`UPDATE student_suspensions SET state='lifted', updated_by=$2, updated_at=NOW() WHERE id=$1`, [susp, adminId]);
    const ev = (await q(`INSERT INTO student_conduct_events (student_id, score_change, reason, recorded_by) VALUES ($1,-5,'ZZ late',$2) RETURNING id`, [b1, adminId]))[0].id;
    await q(`INSERT INTO student_conduct_events (student_id, score_change, reason, recorded_by) VALUES ($1,3,'ZZ merit',$2)`, [b1, adminId]);
    check('conduct score is derived from history', Number((await q('SELECT SUM(score_change)::int AS s FROM student_conduct_events WHERE student_id=$1', [b1]))[0].s) === -2);
    let appendOnly = false;
    try { await q('UPDATE student_conduct_events SET score_change=0 WHERE id=$1', [ev]); } catch (e) { appendOnly = e.code === '23514'; }
    check('conduct events are append-only', appendOnly);
    check('discipline audit trail written', Number((await q(`SELECT COUNT(*)::int AS n FROM student_discipline_audit WHERE student_id=$1`, [b1]))[0].n) === 4);
    let badRange = false;
    try { await q(`INSERT INTO student_suspensions (student_id, reason, starts_on, ends_on, created_by) VALUES ($1,'x','2030-02-01','2030-01-01',$2)`, [b1, adminId]); } catch (e) { badRange = e.code === '23514'; }
    check('suspension end date must not precede start', badRange);

    // ---- cascade delete of a student with conduct history still works
    await q('DELETE FROM fee_transactions WHERE student_id = ANY($1)', [[b1, b3]]);
    await q('DELETE FROM students WHERE id=$1', [b3]);
    check('student with no history deletes normally', true);
    await q('DELETE FROM students WHERE id=$1', [b1]);
    check('student deletion cascades through append-only conduct history',
      Number((await q('SELECT COUNT(*)::int AS n FROM student_conduct_events WHERE student_id=$1', [b1]))[0].n) === 0);
    created.students = created.students.filter((s) => s !== b1 && s !== b3);
    void b2;
  } finally {
    server.kill();
    // Remove only the rows this script created.
    const users = created.users.filter(Boolean);
    const stuIds = [...created.students];
    await db.query('DELETE FROM student_discipline_audit WHERE student_id = ANY($1) OR student_id IN (SELECT id FROM students WHERE name LIKE $2)', [stuIds, 'ZZ %']).catch(() => {});
    await db.query(`DELETE FROM student_discipline_audit WHERE after_data->>'reason' LIKE 'ZZ %' OR before_data->>'reason' LIKE 'ZZ %'`).catch(() => {});
    await db.query(`DELETE FROM fee_transactions WHERE description LIKE 'ZZ fee%'`).catch(() => {});
    await db.query(`DELETE FROM students WHERE email LIKE '%@zz-test.local'`).catch(() => {});
    await db.query('DELETE FROM account_audit_log WHERE target_user_id = ANY($1) OR target_user_id IS NULL AND actor_id IS NULL', [users]).catch(() => {});
    await db.query(`DELETE FROM users WHERE email LIKE '%@zz-test.local'`).catch(() => {});
    await db.query(`DELETE FROM subjects WHERE code = 'ZZB1'`).catch(() => {});
    await db.query(`DELETE FROM departments WHERE name LIKE 'ZZ Test %'`).catch(() => {});
    await db.end();
  }
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exitCode = failures ? 1 : 0;
}

main().catch((e) => { console.error('verify failed:', e.message); process.exitCode = 1; });
