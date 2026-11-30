/**
 * routes/notifications.js
 * Quản lý thông báo người dùng:
 * - GET /api/notifications: Lấy danh sách thông báo
 * - PUT /api/notifications/:id/read: Đánh dấu 1 thông báo đã đọc
 * - PUT /api/notifications/read-all: Đánh dấu tất cả đã đọc
 * - DELETE /api/notifications/:id: Xóa 1 thông báo
 */
'use strict';

const express = require('express');
const router = express.Router();

const getDb = (req) => req.db;

/**
 * GET /api/notifications
 */
router.get('/', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;
    const { is_read } = req.query;

    let sql = `
      SELECT notification_id, user_id, reminder_id, title, message, 
             is_read, read_at, created_at
      FROM notifications
      WHERE user_id = ?
    `;
    const params = [userId];

    if (is_read !== undefined && is_read !== '') {
      sql += ' AND is_read = ?';
      params.push(is_read === 'true' || is_read === '1' ? 1 : 0);
    }

    sql += ' ORDER BY created_at DESC';

    const [rows] = await db.promise().query(sql, params);

    const formatted = (rows || []).map((n) => ({
      ...n,
      is_read: Boolean(n.is_read)
    }));

    return res.status(200).json({ success: true, data: formatted });
  } catch (error) {
    console.error('[GET /notifications]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

/**
 * PUT /api/notifications/:id/read
 */
router.put('/:id/read', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;
    const notificationId = req.params.id;

    const [result] = await db.promise().query(
      `UPDATE notifications
       SET is_read = TRUE, read_at = NOW()
       WHERE notification_id = ? AND user_id = ?`,
      [notificationId, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo hoặc bạn không có quyền.' });
    }

    return res.status(200).json({
      success: true,
      message: 'Đã đánh dấu thông báo là đã đọc.',
      notification_id: Number(notificationId)
    });
  } catch (error) {
    console.error('[PUT /notifications/:id/read]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

/**
 * PUT /api/notifications/read-all
 */
router.put('/read-all', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;

    const [result] = await db.promise().query(
      `UPDATE notifications
       SET is_read = TRUE, read_at = NOW()
       WHERE user_id = ? AND is_read = FALSE`,
      [userId]
    );

    return res.status(200).json({
      success: true,
      message: 'Đã đánh dấu tất cả thông báo là đã đọc.',
      updated_count: result.affectedRows
    });
  } catch (error) {
    console.error('[PUT /notifications/read-all]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

/**
 * DELETE /api/notifications/:id
 */
router.delete('/:id', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;
    const notificationId = req.params.id;

    const [result] = await db.promise().query(
      'DELETE FROM notifications WHERE notification_id = ? AND user_id = ?',
      [notificationId, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo.' });
    }

    return res.status(200).json({ success: true, message: 'Đã xóa thông báo thành công.' });
  } catch (error) {
    console.error('[DELETE /notifications/:id]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

module.exports = router;
