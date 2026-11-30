/**
 * config/db.js
 * Module kết nối MySQL dùng chung cho toàn bộ ứng dụng.
 * Sử dụng biến môi trường từ .env thông qua dotenv.
 */
'use strict';

const mysql = require('mysql2');

const pool = mysql.createPool({
  host:               process.env.DB_HOST     || 'localhost',
  port:               parseInt(process.env.DB_PORT || '3306', 10),
  user:               process.env.DB_USER     || 'root',
  password:           process.env.DB_PASSWORD || '',
  database:           process.env.DB_NAME     || 'timeflow_db',
  waitForConnections: true,
  connectionLimit:    10,
  queueLimit:         0,
  timezone:           '+07:00',
  charset:            'utf8mb4'
});

// Kiểm tra kết nối khi khởi động
pool.getConnection((err, connection) => {
  if (err) {
    console.error('[DB] Kết nối MySQL thất bại:', err.message);
    console.error('[DB] Kiểm tra XAMPP MySQL đã START và database', process.env.DB_NAME, 'đã tạo chưa.');
  } else {
    console.log('[DB] Kết nối MySQL thành công tới database:', process.env.DB_NAME);
    connection.release();
  }
});

module.exports = pool;
