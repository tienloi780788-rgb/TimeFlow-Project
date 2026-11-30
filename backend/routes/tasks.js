/**
 * routes/tasks.js
 * CRUD nhiệm vụ (Eisenhower Matrix – 4 góc phần tư).
 */
'use strict';

const express = require('express');
const router  = express.Router();

const getDb = (req) => req.db;

const VALID_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'];
const VALID_STATUSES   = ['PENDING', 'IN_PROGRESS', 'COMPLETED'];

// ----------------------------------------------------------------
// GET /api/tasks?status=&priority=&category_id=
// ----------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const { status, priority, category_id } = req.query;

    let sql = `
      SELECT t.task_id, t.user_id, t.category_id, t.title, t.description,
             DATE_FORMAT(t.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
             t.priority, t.status, t.created_at, t.updated_at,
             c.name  AS category_name,
             c.color AS category_color
      FROM tasks t
      LEFT JOIN categories c ON t.category_id = c.category_id
      WHERE t.user_id = ?
    `;
    const params = [userId];

    if (status   && VALID_STATUSES.includes(status.toUpperCase()))     { sql += ' AND t.status = ?';   params.push(status.toUpperCase()); }
    if (priority && VALID_PRIORITIES.includes(priority.toUpperCase())) { sql += ' AND t.priority = ?'; params.push(priority.toUpperCase()); }
    if (category_id) { sql += ' AND t.category_id = ?'; params.push(category_id); }

    sql += ' ORDER BY FIELD(t.status,"PENDING","IN_PROGRESS","COMPLETED"), t.due_at ASC, t.created_at DESC';

    const [rows] = await db.promise().query(sql, params);
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[GET /tasks]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// GET /api/tasks/:id
// ----------------------------------------------------------------
router.get('/:id', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const taskId = req.params.id;

    const [rows] = await db.promise().query(
      `SELECT t.task_id, t.user_id, t.category_id, t.title, t.description,
              DATE_FORMAT(t.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
              t.priority, t.status, t.created_at, t.updated_at,
              c.name AS category_name, c.color AS category_color
       FROM tasks t
       LEFT JOIN categories c ON t.category_id = c.category_id
       WHERE t.task_id = ? AND t.user_id = ?`,
      [taskId, userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhiệm vụ.' });
    }
    return res.json({ success: true, data: rows[0] });
  } catch (err) {
    console.error('[GET /tasks/:id]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// POST /api/tasks
// Body: { title, description, category_id, due_at, priority, status }
// ----------------------------------------------------------------
router.post('/', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const { title, description, category_id, due_at, priority, status } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Tiêu đề nhiệm vụ không được để trống.' });
    }

    const taskPriority = VALID_PRIORITIES.includes(String(priority || '').toUpperCase())
      ? priority.toUpperCase() : 'MEDIUM';
    const taskStatus   = VALID_STATUSES.includes(String(status || '').toUpperCase())
      ? status.toUpperCase() : 'PENDING';

    const [result] = await db.promise().query(
      `INSERT INTO tasks (user_id, category_id, title, description, due_at, priority, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId, category_id || null, title.trim(), description || null, due_at || null,
       taskPriority, taskStatus]
    );

    return res.status(201).json({
      success: true,
      message: 'Tạo nhiệm vụ thành công.',
      data: { task_id: result.insertId, user_id: userId, title: title.trim(),
               due_at: due_at || null, priority: taskPriority, status: taskStatus,
               category_id: category_id || null }
    });
  } catch (err) {
    console.error('[POST /tasks]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// PUT /api/tasks/:id
// ----------------------------------------------------------------
router.put('/:id', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const taskId = req.params.id;
    const { title, description, category_id, due_at, priority, status } = req.body;

    const [existing] = await db.promise().query(
      'SELECT * FROM tasks WHERE task_id = ? AND user_id = ?',
      [taskId, userId]
    );
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhiệm vụ.' });
    }

    const cur = existing[0];
    const newTitle    = (title !== undefined)       ? title.trim() : cur.title;
    const newDesc     = (description !== undefined) ? description  : cur.description;
    const newCat      = (category_id !== undefined) ? category_id  : cur.category_id;
    const newDue      = (due_at !== undefined)      ? due_at       : cur.due_at;
    const newPriority = (priority && VALID_PRIORITIES.includes(priority.toUpperCase()))
      ? priority.toUpperCase() : cur.priority;
    const newStatus   = (status && VALID_STATUSES.includes(status.toUpperCase()))
      ? status.toUpperCase() : cur.status;

    await db.promise().query(
      `UPDATE tasks SET category_id=?, title=?, description=?, due_at=?, priority=?, status=?
       WHERE task_id=? AND user_id=?`,
      [newCat || null, newTitle, newDesc, newDue || null, newPriority, newStatus, taskId, userId]
    );

    return res.json({
      success: true,
      message: 'Cập nhật nhiệm vụ thành công.',
      data: { task_id: Number(taskId), title: newTitle, due_at: newDue, priority: newPriority, status: newStatus }
    });
  } catch (err) {
    console.error('[PUT /tasks/:id]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// PATCH /api/tasks/:id/status
// Body: { status }  – Cập nhật nhanh trạng thái
// ----------------------------------------------------------------
router.patch('/:id/status', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const taskId = req.params.id;
    const { status } = req.body;

    if (!status || !VALID_STATUSES.includes(status.toUpperCase())) {
      return res.status(400).json({ success: false, message: `status phải là: ${VALID_STATUSES.join(', ')}` });
    }

    const [result] = await db.promise().query(
      'UPDATE tasks SET status = ? WHERE task_id = ? AND user_id = ?',
      [status.toUpperCase(), taskId, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhiệm vụ.' });
    }
    return res.json({ success: true, message: 'Cập nhật trạng thái thành công.', status: status.toUpperCase() });
  } catch (err) {
    console.error('[PATCH /tasks/:id/status]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// DELETE /api/tasks/:id
// ----------------------------------------------------------------
router.delete('/:id', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const taskId = req.params.id;

    const [result] = await db.promise().query(
      'DELETE FROM tasks WHERE task_id = ? AND user_id = ?',
      [taskId, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhiệm vụ.' });
    }
    return res.json({ success: true, message: 'Đã xóa nhiệm vụ thành công.', task_id: Number(taskId) });
  } catch (err) {
    console.error('[DELETE /tasks/:id]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

module.exports = router;
