/**
 * server.js
 * TimeFlow Backend Server
 */
'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const db = require('./config/db');

// Import middleware xác thực
const { verifyToken, requireAdmin } = require('./middleware/auth');

// Import tất cả các router
const authRoutes = require('./routes/auth');
const categoriesRoutes = require('./routes/categories');
const eventsRoutes = require('./routes/events');
const tasksRoutes = require('./routes/tasks');
const remindersRoutes = require('./routes/reminders');
const notificationsRoutes = require('./routes/notifications');
const aiRoutes = require('./routes/ai');
const adminRoutes = require('./routes/admin');
const exportRoutes = require('./routes/export');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware cơ bản
app.use(cors());
app.use(express.json());

// Gắn pool db vào req để tất cả các router con tái sử dụng
app.use((req, res, next) => {
  req.db = db;
  next();
});

// Gắn các router vào Express app:
// 1. Phân hệ xác thực (công khai)
app.use('/api/auth', authRoutes);

// 2. Các phân hệ người dùng (yêu cầu verifyToken)
app.use('/api/categories', verifyToken, categoriesRoutes);
app.use('/api/events', verifyToken, eventsRoutes);
app.use('/api/tasks', verifyToken, tasksRoutes);
app.use('/api/reminders', verifyToken, remindersRoutes);
app.use('/api/notifications', verifyToken, notificationsRoutes);
app.use('/api/ai', verifyToken, aiRoutes);
app.use('/api/export', verifyToken, exportRoutes);

// 3. Phân hệ quản trị (yêu cầu verifyToken + requireAdmin)
app.use('/api/admin', verifyToken, requireAdmin, adminRoutes);

// Route kiểm tra trạng thái máy chủ
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    app: 'TimeFlow API',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

// Xử lý 404 cho API
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ success: false, message: 'Đường dẫn API không tồn tại.' });
  }
  next();
});

// Middleware xử lý lỗi tập trung
app.use((err, req, res, next) => {
  console.error('[Unhandled Server Error]', err);
  res.status(500).json({
    success: false,
    message: 'Đã xảy ra lỗi nội bộ trên máy chủ.',
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

// Khởi chạy server nếu được chạy trực tiếp
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`[TimeFlow] Server đang chạy tại http://localhost:${PORT}`);
  });
}

module.exports = app;
