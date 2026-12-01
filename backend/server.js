/**
 * server.js
 * TimeFlow Backend Server
 */
'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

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
app.use(express.json({ limit: '5mb' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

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

/**
 * Worker quét các nhắc nhở (reminders) đến giờ và tự động tạo thông báo (notifications)
 */
async function processDueReminders() {
  try {
    const formatBefore = (mins) => {
      if (mins >= 1440) return `${Math.round(mins / 1440)} ngày`;
      if (mins >= 60) return `${Math.round(mins / 60)} tiếng`;
      return `${mins} phút`;
    };

    const [eventReminders] = await db.promise().query(
      `SELECT r.reminder_id, r.remind_before, e.user_id, e.title,
              DATE_FORMAT(e.start_at, '%H:%i %d/%m/%Y') AS start_label
       FROM reminders r
       JOIN events e ON r.event_id = e.event_id
       WHERE r.is_active = TRUE
         AND r.triggered_at IS NULL
         AND e.status != 'CANCELLED'
         AND e.end_at > NOW()
         AND DATE_SUB(e.start_at, INTERVAL r.remind_before MINUTE) <= NOW()`
    );

    for (const r of eventReminders) {
      const [upd] = await db.promise().query(
        'UPDATE reminders SET triggered_at = NOW() WHERE reminder_id = ? AND triggered_at IS NULL',
        [r.reminder_id]
      );
      if (upd.affectedRows > 0) {
        await db.promise().query(
          'INSERT INTO notifications (user_id, reminder_id, title, message) VALUES (?, ?, ?, ?)',
          [
            r.user_id,
            r.reminder_id,
            `⏰ Nhắc lịch: ${r.title}`,
            `Sự kiện "${r.title}" sẽ bắt đầu lúc ${r.start_label} (nhắc trước ${formatBefore(r.remind_before)}).`
          ]
        );
      }
    }

    const [taskReminders] = await db.promise().query(
      `SELECT r.reminder_id, r.remind_before, t.user_id, t.title,
              DATE_FORMAT(t.due_at, '%H:%i %d/%m/%Y') AS due_label
       FROM reminders r
       JOIN tasks t ON r.task_id = t.task_id
       WHERE r.is_active = TRUE
         AND r.triggered_at IS NULL
         AND t.status != 'COMPLETED'
         AND t.due_at IS NOT NULL
         AND DATE_SUB(t.due_at, INTERVAL r.remind_before MINUTE) <= NOW()`
    );

    for (const r of taskReminders) {
      const [upd] = await db.promise().query(
        'UPDATE reminders SET triggered_at = NOW() WHERE reminder_id = ? AND triggered_at IS NULL',
        [r.reminder_id]
      );
      if (upd.affectedRows > 0) {
        await db.promise().query(
          'INSERT INTO notifications (user_id, reminder_id, title, message) VALUES (?, ?, ?, ?)',
          [
            r.user_id,
            r.reminder_id,
            `📝 Nhắc hạn nhiệm vụ: ${r.title}`,
            `Nhiệm vụ "${r.title}" có hạn chót lúc ${r.due_label} (nhắc trước ${formatBefore(r.remind_before)}).`
          ]
        );
      }
    }
  } catch (err) {
    console.error('[Reminder Worker Error]', err.message);
  }
}

// Khởi chạy server nếu được chạy trực tiếp
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`[TimeFlow] Server đang chạy tại http://localhost:${PORT}`);
    // Quét nhắc nhở đến hạn ngay khi khởi động và định kỳ mỗi 30 giây
    processDueReminders();
    setInterval(processDueReminders, 30000);
  });
}

module.exports = app;
