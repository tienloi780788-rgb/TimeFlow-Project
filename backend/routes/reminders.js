/**
 * routes/reminders.js
 * Quản lý nhắc nhở cho sự kiện hoặc nhiệm vụ.
 * Ràng buộc:
 * - chk_reminder_target: Đúng 1 trong 2 (event_id HOẶC task_id)
 * - chk_remind_before: Giá trị phải thuộc [5, 15, 60, 1440] phút
 */
'use strict';

const express = require('express');
const router = express.Router();

const getDb = (req) => req.db;

const VALID_REMIND_BEFORE = [5, 15, 60, 1440];

/**
 * GET /api/reminders
 */
router.get('/', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;

    const sql = `
      SELECT r.reminder_id, r.event_id, r.task_id, r.remind_before, 
             r.is_active, r.triggered_at, r.created_at,
             e.title AS event_title, e.start_at AS event_start_at,
             t.title AS task_title, t.due_at AS task_due_at
      FROM reminders r
      LEFT JOIN events e ON r.event_id = e.event_id
      LEFT JOIN tasks t ON r.task_id = t.task_id
      WHERE (e.user_id = ? AND r.event_id IS NOT NULL)
         OR (t.user_id = ? AND r.task_id IS NOT NULL)
      ORDER BY r.created_at DESC
    `;

    const [rows] = await db.promise().query(sql, [userId, userId]);

    const formatted = (rows || []).map((row) => ({
      reminder_id: row.reminder_id,
      event_id: row.event_id,
      task_id: row.task_id,
      target_type: row.event_id ? 'EVENT' : 'TASK',
      target_title: row.event_id ? row.event_title : row.task_title,
      target_time: row.event_id ? row.event_start_at : row.task_due_at,
      remind_before: row.remind_before,
      is_active: Boolean(row.is_active),
      triggered_at: row.triggered_at,
      created_at: row.created_at
    }));

    return res.status(200).json({ success: true, data: formatted });
  } catch (error) {
    console.error('[GET /reminders]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

/**
 * POST /api/reminders
 * Body: { event_id, task_id, remind_before, is_active }
 */
router.post('/', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;
    const { event_id, task_id, remind_before, is_active } = req.body;

    const hasEvent = event_id !== undefined && event_id !== null && event_id !== '';
    const hasTask = task_id !== undefined && task_id !== null && task_id !== '';

    if ((hasEvent && hasTask) || (!hasEvent && !hasTask)) {
      return res.status(400).json({
        success: false,
        message: 'Nhắc nhở phải gắn vào chính xác một Sự kiện (event_id) HOẶC một Nhiệm vụ (task_id).'
      });
    }

    const remindMinutes = parseInt(remind_before, 10);
    if (!VALID_REMIND_BEFORE.includes(remindMinutes)) {
      return res.status(400).json({
        success: false,
        message: `remind_before không hợp lệ. Chỉ chấp nhận các mốc: ${VALID_REMIND_BEFORE.join(', ')} phút.`
      });
    }

    const activeStatus = is_active !== undefined ? Boolean(is_active) : true;

    // Kiểm tra quyền sở hữu đối tượng đích
    if (hasEvent) {
      const [events] = await db.promise().query(
        'SELECT event_id, title FROM events WHERE event_id = ? AND user_id = ?',
        [event_id, userId]
      );
      if (events.length === 0) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy sự kiện hoặc bạn không có quyền.' });
      }
    } else {
      const [tasks] = await db.promise().query(
        'SELECT task_id, title FROM tasks WHERE task_id = ? AND user_id = ?',
        [task_id, userId]
      );
      if (tasks.length === 0) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy nhiệm vụ hoặc bạn không có quyền.' });
      }
    }

    const insertSql = `
      INSERT INTO reminders (event_id, task_id, remind_before, is_active)
      VALUES (?, ?, ?, ?)
    `;

    try {
      const [result] = await db.promise().query(
        insertSql,
        [hasEvent ? event_id : null, hasTask ? task_id : null, remindMinutes, activeStatus]
      );

      return res.status(201).json({
        success: true,
        message: 'Tạo nhắc nhở thành công.',
        data: {
          reminder_id: result.insertId,
          event_id: hasEvent ? event_id : null,
          task_id: hasTask ? task_id : null,
          remind_before: remindMinutes,
          is_active: activeStatus
        }
      });
    } catch (insertErr) {
      if (insertErr.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({
          success: false,
          message: 'Nhắc nhở với khoảng thời gian này đã tồn tại cho mục đã chọn.'
        });
      }
      throw insertErr;
    }
  } catch (error) {
    console.error('[POST /reminders]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

/**
 * DELETE /api/reminders/:id
 */
router.delete('/:id', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;
    const reminderId = req.params.id;

    // Kiểm tra reminder thuộc về event hoặc task của user này
    const checkSql = `
      SELECT r.reminder_id
      FROM reminders r
      LEFT JOIN events e ON r.event_id = e.event_id
      LEFT JOIN tasks t ON r.task_id = t.task_id
      WHERE r.reminder_id = ?
        AND ((e.user_id = ? AND r.event_id IS NOT NULL) OR (t.user_id = ? AND r.task_id IS NOT NULL))
    `;

    const [rows] = await db.promise().query(checkSql, [reminderId, userId, userId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhắc nhở hoặc bạn không có quyền xóa.' });
    }

    await db.promise().query('DELETE FROM reminders WHERE reminder_id = ?', [reminderId]);

    return res.status(200).json({
      success: true,
      message: 'Đã xóa nhắc nhở thành công.',
      reminder_id: Number(reminderId)
    });
  } catch (error) {
    console.error('[DELETE /reminders/:id]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

module.exports = router;
