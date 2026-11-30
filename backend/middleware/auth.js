/**
 * middleware/auth.js
 * Xác thực JWT token từ Authorization header (Bearer token).
 * Token phải chứa { user_id, role }.
 */
'use strict';

const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'timeflow_secret_key_change_me_in_production';

/**
 * Middleware: Xác thực token hợp lệ → gán req.user = decoded payload
 */
const verifyToken = (req, res, next) => {
  const authHeader = req.headers['authorization'] || req.headers['Authorization'];

  if (!authHeader) {
    return res.status(401).json({ success: false, message: 'Yêu cầu xác thực. Vui lòng đăng nhập.' });
  }

  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : authHeader.trim();

  if (!token) {
    return res.status(401).json({ success: false, message: 'Token không hợp lệ hoặc bị trống.' });
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      const isExpired = err.name === 'TokenExpiredError';
      return res.status(401).json({
        success: false,
        message: isExpired ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' : 'Token không hợp lệ.',
        expired: isExpired
      });
    }

    req.user = decoded;
    next();
  });
};

/**
 * Middleware: Chỉ cho phép ADMIN truy cập
 */
const requireAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'ADMIN') {
    return res.status(403).json({ success: false, message: 'Chỉ quản trị viên mới có quyền truy cập.' });
  }
  next();
};

module.exports = verifyToken;
module.exports.verifyToken = verifyToken;
module.exports.requireAdmin = requireAdmin;
