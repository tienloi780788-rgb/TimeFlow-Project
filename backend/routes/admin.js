/**
 * routes/admin.js
 * Phân hệ Quản trị hệ thống (Dành riêng cho ADMIN):
 * - GET /api/admin/dashboard: Thống kê tổng quan hệ thống
 * - GET /api/admin/users: Danh sách người dùng (tìm kiếm, phân trang)
 * - PATCH /api/admin/users/:id/status: Khóa / Mở khóa tài khoản
 * - DELETE /api/admin/users/:id: Xóa tài khoản người dùng
 */
'use strict';

const express = require('express');
const router = express.Router();

const getDb = (req) => req.db;

/**
 * GET /api/admin/dashboard
 * Thống kê tổng quan cho màn hình Admin
 */
router.get('/dashboard', async (req, res) => {
  try {
    const db = getDb(req);

    // 1. Tổng số người dùng & phân loại trạng thái
    const [userStats] = await db.promise().query(`
      SELECT 
        COUNT(*) AS total_users,
        SUM(CASE WHEN role = 'ADMIN' THEN 1 ELSE 0 END) AS admin_users,
        SUM(CASE WHEN role = 'USER' THEN 1 ELSE 0 END) AS regular_users,
        SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_users,
        SUM(CASE WHEN status = 'LOCKED' THEN 1 ELSE 0 END) AS locked_users
      FROM users
    `);

    // 2. Tổng số sự kiện & thống kê theo trạng thái
    const [eventStats] = await db.promise().query(`
      SELECT 
        COUNT(*) AS total_events,
        SUM(CASE WHEN status = 'SCHEDULED' THEN 1 ELSE 0 END) AS scheduled_events,
        SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_events,
        SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_events
      FROM events
    `);

    // 3. Tổng số nhiệm vụ & thống kê
    const [taskStats] = await db.promise().query(`
      SELECT 
        COUNT(*) AS total_tasks,
        SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending_tasks,
        SUM(CASE WHEN status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS in_progress_tasks,
        SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_tasks
      FROM tasks
    `);

    // 4. Danh sách 5 người dùng đăng ký gần đây nhất
    const [recentUsers] = await db.promise().query(`
      SELECT user_id, name, email, role, status, created_at
      FROM users
      ORDER BY created_at DESC
      LIMIT 5
    `);

    // 5. Thống kê số lượng cuộc hội thoại AI
    const [aiStats] = await db.promise().query(`
      SELECT COUNT(*) AS total_conversations FROM ai_conversations
    `);

    return res.status(200).json({
      success: true,
      data: {
        users: userStats[0],
        events: eventStats[0],
        tasks: taskStats[0],
        ai_conversations_count: aiStats[0]?.total_conversations || 0,
        recent_users: recentUsers
      }
    });
  } catch (error) {
    console.error('[GET /admin/dashboard]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống khi tải dashboard quản trị.' });
  }
});

/**
 * GET /api/admin/users
 * Lấy danh sách người dùng có phân trang & tìm kiếm theo name / email
 * Query: q, role, status, page, limit
 */
router.get('/users', async (req, res) => {
  try {
    const db = getDb(req);
    const { q, role, status, page = 1, limit = 10 } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10)));
    const offset = (pageNum - 1) * limitNum;

    let whereClause = 'WHERE 1=1';
    const params = [];

    if (q && q.trim() !== '') {
      whereClause += ' AND (name LIKE ? OR email LIKE ?)';
      const keyword = `%${q.trim()}%`;
      params.push(keyword, keyword);
    }

    if (role && ['USER', 'ADMIN'].includes(role.toUpperCase())) {
      whereClause += ' AND role = ?';
      params.push(role.toUpperCase());
    }

    if (status && ['ACTIVE', 'LOCKED'].includes(status.toUpperCase())) {
      whereClause += ' AND status = ?';
      params.push(status.toUpperCase());
    }

    // Đếm tổng số
    const [countResult] = await db.promise().query(
      `SELECT COUNT(*) AS total FROM users ${whereClause}`,
      params
    );
    const total = countResult[0].total;

    // Lấy dữ liệu trang hiện tại
    const listSql = `
      SELECT user_id, name, email, avatar_url, role, status, created_at, updated_at
      FROM users
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `;
    const [users] = await db.promise().query(listSql, [...params, limitNum, offset]);

    return res.status(200).json({
      success: true,
      data: users,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        total_pages: Math.ceil(total / limitNum)
      }
    });
  } catch (error) {
    console.error('[GET /admin/users]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống khi tải danh sách người dùng.' });
  }
});

/**
 * PATCH /api/admin/users/:id/status
 * Body: { status: 'ACTIVE' | 'LOCKED' }
 * Khóa hoặc mở khóa tài khoản
 */
router.patch('/users/:id/status', async (req, res) => {
  try {
    const db = getDb(req);
    const targetUserId = parseInt(req.params.id, 10);
    const currentAdminId = req.user.user_id;
    const { status } = req.body;

    if (!status || !['ACTIVE', 'LOCKED'].includes(status.toUpperCase())) {
      return res.status(400).json({ success: false, message: 'Trạng thái chỉ có thể là ACTIVE hoặc LOCKED.' });
    }

    // Không cho phép Admin tự khóa tài khoản của chính mình
    if (targetUserId === currentAdminId) {
      return res.status(400).json({ success: false, message: 'Bạn không thể tự khóa tài khoản của chính mình.' });
    }

    const [existing] = await db.promise().query('SELECT user_id, role, name FROM users WHERE user_id = ?', [targetUserId]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
    }

    await db.promise().query('UPDATE users SET status = ? WHERE user_id = ?', [status.toUpperCase(), targetUserId]);

    return res.status(200).json({
      success: true,
      message: `Đã ${status.toUpperCase() === 'LOCKED' ? 'khóa' : 'mở khóa'} tài khoản thành công.`,
      user_id: targetUserId,
      status: status.toUpperCase()
    });
  } catch (error) {
    console.error('[PATCH /admin/users/:id/status]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

/**
 * DELETE /api/admin/users/:id
 * Xóa người dùng (các dữ liệu liên kết sẽ bị xóa theo cơ chế ON DELETE CASCADE)
 */
router.delete('/users/:id', async (req, res) => {
  try {
    const db = getDb(req);
    const targetUserId = parseInt(req.params.id, 10);
    const currentAdminId = req.user.user_id;

    // Không cho phép Admin tự xóa chính mình
    if (targetUserId === currentAdminId) {
      return res.status(400).json({ success: false, message: 'Bạn không thể tự xóa tài khoản của chính mình.' });
    }

    const [existing] = await db.promise().query('SELECT user_id, name FROM users WHERE user_id = ?', [targetUserId]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng để xóa.' });
    }

    await db.promise().query('DELETE FROM users WHERE user_id = ?', [targetUserId]);

    return res.status(200).json({
      success: true,
      message: 'Đã xóa người dùng thành công.',
      user_id: targetUserId
    });
  } catch (error) {
    console.error('[DELETE /admin/users/:id]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xóa người dùng.' });
  }
});

module.exports = router;
