/**
 * routes/auth.js
 * Đăng ký, đăng nhập, hồ sơ cá nhân, đổi mật khẩu.
 */
'use strict';

const express  = require('express');
const router   = express.Router();
const fs       = require('fs');
const path     = require('path');
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const { verifyToken } = require('../middleware/auth');

const AVATARS_DIR = path.join(__dirname, '..', 'uploads', 'avatars');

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
      'SELECT user_id, name, email, avatar_url, password_hash, role, status FROM users WHERE email = ?',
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
      user: {
        user_id: user.user_id,
        name: user.name,
        email: user.email,
        avatar_url: user.avatar_url || null,
        role: user.role,
        status: user.status
      }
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
// Helper: Lưu ảnh đại diện base64 ra thư mục uploads/avatars
// ----------------------------------------------------------------
function saveBase64Avatar(userId, image, req) {
  const match = String(image).match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    const err = new Error('Định dạng ảnh không được hỗ trợ (chỉ chấp nhận PNG, JPG, WebP, GIF).');
    err.status = 400;
    throw err;
  }

  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const base64Clean = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Clean, 'base64');
  if (buffer.length > 2 * 1024 * 1024) {
    const err = new Error('Ảnh đại diện vượt quá dung lượng cho phép (tối đa 2MB).');
    err.status = 400;
    throw err;
  }

  fs.mkdirSync(AVATARS_DIR, { recursive: true });

  const prefix = `user_${userId}_`;
  try {
    fs.readdirSync(AVATARS_DIR)
      .filter(f => f.startsWith(prefix))
      .forEach(f => fs.unlinkSync(path.join(AVATARS_DIR, f)));
  } catch (_) { /* bỏ qua nếu không xóa được file cũ */ }

  const filename = `${prefix}${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(AVATARS_DIR, filename), buffer);

  return `${req.protocol}://${req.get('host')}/uploads/avatars/${filename}`;
}

// ----------------------------------------------------------------
// PUT /api/auth/profile  (cần đăng nhập) – cập nhật tên + avatar
// Body: { name, avatar_url }
// ----------------------------------------------------------------
router.put('/profile', verifyToken, async (req, res) => {
  try {
    const { name } = req.body;
    let { avatar_url } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Tên không được để trống.' });
    }

    if (typeof avatar_url === 'string' && avatar_url.startsWith('data:image/')) {
      avatar_url = saveBase64Avatar(req.user.user_id, avatar_url, req);
    }

    const db = getDb(req);
    await db.promise().query(
      'UPDATE users SET name = ?, avatar_url = ? WHERE user_id = ?',
      [name.trim(), avatar_url || null, req.user.user_id]
    );

    return res.status(200).json({
      success: true,
      message: 'Cập nhật hồ sơ thành công.',
      avatar_url: avatar_url || null
    });
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ success: false, message: err.message });
    }
    console.error('[PUT /auth/profile]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// POST /api/auth/avatar  (cần đăng nhập) – tải ảnh đại diện từ máy tính
// Body: { image: "data:image/jpeg;base64,..." }
// ----------------------------------------------------------------
router.post('/avatar', verifyToken, async (req, res) => {
  try {
    const { image } = req.body || {};
    if (!image || typeof image !== 'string') {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn tệp ảnh hợp lệ.' });
    }

    const avatarUrl = saveBase64Avatar(req.user.user_id, image, req);
    const db = getDb(req);
    await db.promise().query(
      'UPDATE users SET avatar_url = ? WHERE user_id = ?',
      [avatarUrl, req.user.user_id]
    );

    return res.status(200).json({
      success: true,
      message: 'Cập nhật ảnh đại diện thành công.',
      avatar_url: avatarUrl
    });
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ success: false, message: err.message });
    }
    console.error('[POST /auth/avatar]', err);
    return res.status(500).json({ success: false, message: 'Không thể lưu ảnh đại diện. Vui lòng thử lại.' });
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
