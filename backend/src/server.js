require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool, query } = require('./db');
const { requireAuth, requireRole } = require('./auth');

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || true }));
app.use(express.json({ limit: '1mb' }));
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const tokenFor = user => jwt.sign(
  { id: user.id, name: user.name, email: user.email, role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: '12h' }
);

function normaliseAssignmentInput(body) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const oneDriveUrl = typeof body.oneDriveUrl === 'string' ? body.oneDriveUrl.trim() : '';
  const dueDate = body.dueDate || null;
  const assignToAllGroups = body.assignToAllGroups === true;
  const groupIds = Array.isArray(body.groupIds)
    ? [...new Set(body.groupIds.map(Number).filter(Number.isInteger))]
    : [];
  return { title, description, oneDriveUrl, dueDate, assignToAllGroups, groupIds };
}

async function resolveGroupIds(client, input) {
  if (input.assignToAllGroups) {
    const { rows } = await client.query('SELECT id FROM groups ORDER BY id');
    return rows.map(row => Number(row.id));
  }
  return input.groupIds;
}

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'joineazy-api' }));

app.post('/api/auth/register', asyncRoute(async (req, res) => {
  const { name, email, password } = req.body;
  if (!name?.trim() || !email?.trim() || !password || password.length < 8) {
    return res.status(400).json({ error: 'Name, email and password (minimum 8 characters) are required' });
  }
  const hash = await bcrypt.hash(password, 12);
  try {
    const { rows } = await query(
      "INSERT INTO users(name,email,password_hash,role) VALUES($1,LOWER($2),$3,'student') RETURNING id,name,email,role",
      [name.trim(), email.trim(), hash]
    );
    res.status(201).json({ token: tokenFor(rows[0]), user: rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Email already registered' });
    throw error;
  }
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await query('SELECT * FROM users WHERE email=LOWER($1)', [email || '']);
  if (!rows[0] || !(await bcrypt.compare(password || '', rows[0].password_hash))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  const user = { id: rows[0].id, name: rows[0].name, email: rows[0].email, role: rows[0].role };
  res.json({ token: tokenFor(user), user });
}));

app.get('/api/me', requireAuth, (req, res) => res.json({ user: req.user }));

app.post('/api/groups', requireAuth, requireRole('student'), asyncRoute(async (req, res) => {
  const { name, description = '' } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Group name is required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'INSERT INTO groups(name,description,created_by) VALUES($1,$2,$3) RETURNING *',
      [name.trim(), description, req.user.id]
    );
    await client.query('INSERT INTO group_members(group_id,user_id) VALUES($1,$2)', [rows[0].id, req.user.id]);
    await client.query('COMMIT');
    res.status(201).json({ group: rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

app.get('/api/groups', requireAuth, asyncRoute(async (req, res) => {
  const sql = req.user.role === 'admin'
    ? `SELECT g.*,u.name AS creator,COUNT(gm.user_id)::int AS member_count
       FROM groups g JOIN users u ON u.id=g.created_by
       LEFT JOIN group_members gm ON gm.group_id=g.id
       GROUP BY g.id,u.name ORDER BY g.created_at DESC`
    : `SELECT g.*,u.name AS creator,COUNT(gm.user_id)::int AS member_count
       FROM groups g
       JOIN group_members mine ON mine.group_id=g.id AND mine.user_id=$1
       JOIN users u ON u.id=g.created_by
       LEFT JOIN group_members gm ON gm.group_id=g.id
       GROUP BY g.id,u.name ORDER BY g.created_at DESC`;
  const { rows } = await query(sql, req.user.role === 'admin' ? [] : [req.user.id]);
  res.json({ groups: rows });
}));

app.post('/api/groups/:id/members', requireAuth, requireRole('student'), asyncRoute(async (req, res) => {
  const groupId = req.params.id;
  const email = (req.body.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'Student email is required' });
  const { rows: groupRows } = await query(
    'SELECT * FROM groups WHERE id=$1 AND created_by=$2', [groupId, req.user.id]
  );
  if (!groupRows[0]) return res.status(404).json({ error: 'Group not found or you are not its creator' });
  const { rows: users } = await query("SELECT id FROM users WHERE email=$1 AND role='student'", [email]);
  if (!users[0]) return res.status(404).json({ error: 'No student found with that email' });
  await query('INSERT INTO group_members(group_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [groupId, users[0].id]);
  res.json({ ok: true, message: 'Member added' });
}));

app.post('/api/assignments', requireAuth, requireRole('admin'), asyncRoute(async (req, res) => {
  const input = normaliseAssignmentInput(req.body);
  if (!input.title) return res.status(400).json({ error: 'Assignment title is required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const groupIds = await resolveGroupIds(client, input);
    if (!groupIds.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Select at least one group or choose all groups' });
    }
    const { rows } = await client.query(
      `INSERT INTO assignments(title,description,due_date,onedrive_url,created_by)
       VALUES($1,$2,$3,$4,$5) RETURNING *`,
      [input.title, input.description, input.dueDate, input.oneDriveUrl, req.user.id]
    );
    for (const groupId of groupIds) {
      await client.query(
        'INSERT INTO assignment_groups(assignment_id,group_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [rows[0].id, groupId]
      );
    }
    await client.query('COMMIT');
    res.status(201).json({ assignment: rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

app.put('/api/assignments/:id', requireAuth, requireRole('admin'), asyncRoute(async (req, res) => {
  const input = normaliseAssignmentInput(req.body);
  if (!input.title) return res.status(400).json({ error: 'Assignment title is required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const groupIds = await resolveGroupIds(client, input);
    if (!groupIds.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Select at least one group or choose all groups' });
    }
    const { rows } = await client.query(
      `UPDATE assignments SET title=$1,description=$2,due_date=$3,onedrive_url=$4
       WHERE id=$5 RETURNING *`,
      [input.title, input.description, input.dueDate, input.oneDriveUrl, req.params.id]
    );
    if (!rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Assignment not found' });
    }
    await client.query('DELETE FROM assignment_groups WHERE assignment_id=$1', [req.params.id]);
    for (const groupId of groupIds) {
      await client.query(
        'INSERT INTO assignment_groups(assignment_id,group_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [req.params.id, groupId]
      );
    }
    await client.query(
      'DELETE FROM submission_confirmations WHERE assignment_id=$1 AND NOT (group_id = ANY($2::bigint[]))',
      [req.params.id, groupIds]
    );
    await client.query('COMMIT');
    res.json({ assignment: rows[0], message: 'Assignment updated' });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

app.get('/api/assignments', requireAuth, asyncRoute(async (req, res) => {
  if (req.user.role === 'admin') {
    const { rows } = await query(
      `SELECT a.*,
         COUNT(DISTINCT sc.id)::int AS confirmations,
         COUNT(DISTINCT ag.group_id)::int AS group_count,
         COALESCE(ARRAY_AGG(DISTINCT ag.group_id) FILTER (WHERE ag.group_id IS NOT NULL),'{}') AS group_ids
       FROM assignments a
       LEFT JOIN assignment_groups ag ON ag.assignment_id=a.id
       LEFT JOIN submission_confirmations sc ON sc.assignment_id=a.id
       GROUP BY a.id ORDER BY a.created_at DESC`
    );
    return res.json({ assignments: rows });
  }
  const { rows } = await query(
    `SELECT a.*, ag.group_id, g.name AS group_name,
       (SELECT COUNT(*) FROM submission_confirmations sc
        WHERE sc.assignment_id=a.id AND sc.group_id=ag.group_id)::int AS confirmations,
       EXISTS (SELECT 1 FROM submission_confirmations mine
               WHERE mine.assignment_id=a.id AND mine.group_id=ag.group_id AND mine.user_id=$1) AS has_confirmed
     FROM assignments a
     JOIN assignment_groups ag ON ag.assignment_id=a.id
     JOIN groups g ON g.id=ag.group_id
     JOIN group_members gm ON gm.group_id=ag.group_id AND gm.user_id=$1
     ORDER BY a.created_at DESC`,
    [req.user.id]
  );
  res.json({ assignments: rows });
}));

app.post('/api/assignments/:id/confirm', requireAuth, requireRole('student'), asyncRoute(async (req, res) => {
  const { groupId, submitted } = req.body;
  if (submitted !== true) return res.status(400).json({ error: 'Confirm that you have submitted the assignment first' });
  const { rows } = await query(
    `SELECT 1 FROM assignment_groups ag
     JOIN group_members gm ON gm.group_id=ag.group_id
     WHERE ag.assignment_id=$1 AND ag.group_id=$2 AND gm.user_id=$3`,
    [req.params.id, groupId, req.user.id]
  );
  if (!rows[0]) return res.status(403).json({ error: 'You are not a member of the assigned group' });
  await query(
    'INSERT INTO submission_confirmations(assignment_id,group_id,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
    [req.params.id, groupId, req.user.id]
  );
  res.json({ ok: true, message: 'Your submission confirmation has been recorded' });
}));

app.get('/api/admin/analytics', requireAuth, requireRole('admin'), asyncRoute(async (req, res) => {
  const { rows } = await query(
    `SELECT
       (SELECT COUNT(*) FROM users WHERE role='student')::int AS students,
       (SELECT COUNT(*) FROM groups)::int AS groups,
       (SELECT COUNT(*) FROM assignments)::int AS assignments,
       (SELECT COUNT(*) FROM submission_confirmations)::int AS confirmations`
  );
  res.json({ analytics: rows[0] });
}));

app.get('/api/admin/progress', requireAuth, requireRole('admin'), asyncRoute(async (req, res) => {
  const { rows: groupRows } = await query(
    `SELECT a.id AS assignment_id,a.title AS assignment_title,a.due_date,
       g.id AS group_id,g.name AS group_name,
       COUNT(DISTINCT member_user.id)::int AS student_count,
       COUNT(DISTINCT sc.user_id)::int AS confirmed_count
     FROM assignments a
     JOIN assignment_groups ag ON ag.assignment_id=a.id
     JOIN groups g ON g.id=ag.group_id
     LEFT JOIN group_members gm ON gm.group_id=g.id
     LEFT JOIN users member_user ON member_user.id=gm.user_id AND member_user.role='student'
     LEFT JOIN submission_confirmations sc
       ON sc.assignment_id=a.id AND sc.group_id=g.id AND sc.user_id=member_user.id
     GROUP BY a.id,a.title,a.due_date,g.id,g.name
     ORDER BY a.created_at DESC,g.name`
  );
  const { rows: studentRows } = await query(
    `SELECT a.id AS assignment_id,g.id AS group_id,
       u.id AS student_id,u.name AS student_name,u.email,
       (sc.id IS NOT NULL) AS confirmed,sc.confirmed_at
     FROM assignments a
     JOIN assignment_groups ag ON ag.assignment_id=a.id
     JOIN groups g ON g.id=ag.group_id
     JOIN group_members gm ON gm.group_id=g.id
     JOIN users u ON u.id=gm.user_id AND u.role='student'
     LEFT JOIN submission_confirmations sc
       ON sc.assignment_id=a.id AND sc.group_id=g.id AND sc.user_id=u.id
     ORDER BY a.created_at DESC,g.name,u.name`
  );
  const progress = groupRows.map(group => ({
    ...group,
    students: studentRows
      .filter(student => Number(student.assignment_id) === Number(group.assignment_id)
        && Number(student.group_id) === Number(group.group_id))
      .map(student => ({
        id: student.student_id,
        name: student.student_name,
        email: student.email,
        confirmed: student.confirmed,
        confirmedAt: student.confirmed_at
      })),
    pending_count: Math.max(0, Number(group.student_count) - Number(group.confirmed_count)),
    completion_percent: Number(group.student_count)
      ? Math.round((Number(group.confirmed_count) / Number(group.student_count)) * 100)
      : 0
  }));
  res.json({ progress });
}));

app.use((err, req, res, next) => {
  console.error(err);
  if (err.code === '23503') return res.status(400).json({ error: 'One or more selected groups do not exist' });
  res.status(500).json({ error: 'Server error' });
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`Joineazy API listening on ${port}`));
