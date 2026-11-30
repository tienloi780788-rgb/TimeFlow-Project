/**
 * routes/auth.js
 * Đăng ký, đăng nhập, hồ sơ cá nhân, đổi mật khẩu.
 */
'use strict';

const express  = require('express');
const router   = express.Router();
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const { verifyToken } = require('../middleware/auth');

const JWT_SECRET     = process.env.JWT_SECRET     || 'timeflow_secret_key_change_me_in_production';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '1d';

// ----------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------
const getDb = (req) => req.db;

const signToken = (payload) =>
  jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });

// Validate email đơn giản
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

// ----------------------------------------------------------------
// POST /api/auth/register
// Body: { name, email, password }
// ----------------------------------------------------------------
router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;

    // Validation
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ họ tên, email và mật khẩu.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ success: false, message: 'Địa chỉ email không hợp lệ.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Mật khẩu phải có ít nhất 6 ký tự.' });
    }

    const db = getDb(req);
    const normalEmail = email.trim().toLowerCase();

    // Kiểm tra email trùng
    const [existing] = await db.promise().query(
      'SELECT user_id FROM users WHERE email = ?',
      [normalEmail]
    );
    if (existing.length > 0) {
      return res.status(409).json({ success: false, message: 'Email này đã được đăng ký. Vui lòng dùng email khác.' });
    }

    // Hash mật khẩu
    const passwordHash = await bcrypt.hash(password, 12);

    // Tạo user
    const [result] = await db.promise().query(
      `INSERT INTO users (name, email, password_hash, role, status)
       VALUES (?, ?, ?, 'USER', 'ACTIVE')`,
      [name.trim(), normalEmail, passwordHash]
    );

    const userId = result.insertId;

    // Tạo danh mục mặc định cho user mới
    await createDefaultCategories(db, userId);

    const token = signToken({ user_id: userId, role: 'USER', email: normalEmail, name: name.trim() });

    return res.status(201).json({
      success: true,
      message: 'Đăng ký thành công! Chào mừng bạn đến với TimeFlow.',
      token,
      user: { user_id: userId, name: name.trim(), email: normalEmail, role: 'USER', status: 'ACTIVE' }
    });
  } catch (err) {
    console.error('[POST /auth/register]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống. Vui lòng thử lại.' });
  }
});

// ----------------------------------------------------------------
// POST /api/auth/login
// Body: { email, password }
// ----------------------------------------------------------------
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập email và mật khẩu.' });
    }

    const db = getDb(req);

    const [rows] = await db.promise().query(
      'SELECT user_id, name, email, password_hash, role, status FROM users WHERE email = ?',
      [email.trim().toLowerCase()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không chính xác.' });
    }

    const user = rows[0];

    if (user.status === 'LOCKED') {
      return res.status(403).json({ success: false, message: 'Tài khoản đã bị khóa. Liên hệ quản trị viên để được hỗ trợ.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không chính xác.' });
    }

    const token = signToken({ user_id: user.user_id, role: user.role, email: user.email, name: user.name });

    return res.status(200).json({
      success: true,
      message: 'Đăng nhập thành công.',
      token,
      user: { user_id: user.user_id, name: user.name, email: user.email, role: user.role, status: user.status }
    });
  } catch (err) {
    console.error('[POST /auth/login]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống. Vui lòng thử lại.' });
  }
});

// ----------------------------------------------------------------
// GET /api/auth/profile  (cần đăng nhập)
// ----------------------------------------------------------------
router.get('/profile', verifyToken, async (req, res) => {
  try {
    const db = getDb(req);
    const [rows] = await db.promise().query(
      'SELECT user_id, name, email, avatar_url, role, status, created_at, updated_at FROM users WHERE user_id = ?',
      [req.user.user_id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
    }
    return res.status(200).json({ success: true, data: rows[0] });
  } catch (err) {
    console.error('[GET /auth/profile]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// PUT /api/auth/profile  (cần đăng nhập) – cập nhật tên + avatar
// Body: { name, avatar_url }
// ----------------------------------------------------------------
router.put('/profile', verifyToken, async (req, res) => {
  try {
    const { name, avatar_url } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Tên không được để trống.' });
    }

    const db = getDb(req);
    await db.promise().query(
      'UPDATE users SET name = ?, avatar_url = ? WHERE user_id = ?',
      [name.trim(), avatar_url || null, req.user.user_id]
    );

    return res.status(200).json({ success: true, message: 'Cập nhật hồ sơ thành công.' });
  } catch (err) {
    console.error('[PUT /auth/profile]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// PUT /api/auth/change-password  (cần đăng nhập)
// Body: { current_password, new_password }
// ----------------------------------------------------------------
router.put('/change-password', verifyToken, async (req, res) => {
  try {
    const { current_password, new_password } = req.body;

    if (!current_password || !new_password) {
      return res.status(400).json({ success: false, message: 'Vui lòng cung cấp mật khẩu hiện tại và mật khẩu mới.' });
    }
    if (new_password.length < 6) {
      return res.status(400).json({ success: false, message: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
    }

    const db = getDb(req);
    const [rows] = await db.promise().query(
      'SELECT password_hash FROM users WHERE user_id = ?',
      [req.user.user_id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    const isMatch = await bcrypt.compare(current_password, rows[0].password_hash);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không chính xác.' });
    }

    const newHash = await bcrypt.hash(new_password, 12);
    await db.promise().query(
      'UPDATE users SET password_hash = ? WHERE user_id = ?',
      [newHash, req.user.user_id]
    );

    return res.status(200).json({ success: true, message: 'Đổi mật khẩu thành công.' });
  } catch (err) {
    console.error('[PUT /auth/change-password]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// POST /api/auth/logout  (stateless JWT - chỉ xóa phía client)
// ----------------------------------------------------------------
router.post('/logout', verifyToken, (req, res) => {
  return res.status(200).json({ success: true, message: 'Đăng xuất thành công.' });
});

// ----------------------------------------------------------------
// Helpers nội bộ
// ----------------------------------------------------------------
async function createDefaultCategories(db, userId) {
  const defaults = [
    { name: 'Học tập',  color: '#6366f1', type: 'EVENT' },
    { name: 'Làm việc', color: '#0ea5e9', type: 'EVENT' },
    { name: 'Sức khỏe', color: '#10b981', type: 'EVENT' },
    { name: 'Giải trí', color: '#f59e0b', type: 'EVENT' },
    { name: 'Học tập',  color: '#6366f1', type: 'TASK'  },
    { name: 'Làm việc', color: '#0ea5e9', type: 'TASK'  },
  ];
  for (const cat of defaults) {
    try {
      await db.promise().query(
        `INSERT IGNORE INTO categories (user_id, name, color, category_type, is_default)
         VALUES (?, ?, ?, ?, TRUE)`,
        [userId, cat.name, cat.color, cat.type]
      );
    } catch (_) { /* bỏ qua lỗi trùng */ }
  }
}

module.exports = router;
