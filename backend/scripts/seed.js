/**
 * scripts/seed.js
 * Script khởi tạo tài khoản Quản trị viên (Admin) và dữ liệu demo mẫu.
 *
 * Cách chạy:
 *   node scripts/seed.js          -> Chỉ tạo/cập nhật tài khoản Admin từ biến môi trường (.env)
 *   node scripts/seed.js --demo   -> Tạo Admin VÀ nạp thêm dữ liệu demo mẫu (sự kiện, nhiệm vụ, nhắc nhở)
 *
 * Biến môi trường sử dụng (.env):
 *   SEED_ADMIN_NAME=Admin TimeFlow
 *   SEED_ADMIN_EMAIL=admin@timeflow.local
 *   SEED_ADMIN_PASSWORD=Admin@2024!
 */
'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');

async function runSeed() {
  const isDemo = process.argv.includes('--demo');

  console.log('========================================================');
  console.log('         TimeFlow Database Seeder');
  console.log('========================================================');

  const dbConfig = {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'timeflow_db',
    timezone: '+07:00'
  };

  let connection;
  try {
    connection = await mysql.createConnection(dbConfig);
    console.log(`[OK] Kết nối cơ sở dữ liệu "${dbConfig.database}" thành công.`);
  } catch (connErr) {
    console.error('[LỖI] Không thể kết nối MySQL:', connErr.message);
    console.error('Hãy kiểm tra XAMPP MySQL đã được START và database đã được tạo.');
    process.exit(1);
  }

  try {
    // ---------------------------------------------------------------
    // 1. Tạo tài khoản Admin từ biến môi trường
    // ---------------------------------------------------------------
    const adminName = process.env.SEED_ADMIN_NAME || 'Quản Trị Viên';
    const adminEmail = (process.env.SEED_ADMIN_EMAIL || 'admin@timeflow.local').trim().toLowerCase();
    const adminRawPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@2024!';

    console.log(`\n[1] Đang khởi tạo tài khoản Admin:`);
    console.log(`    - Tên:      ${adminName}`);
    console.log(`    - Email:    ${adminEmail}`);
    console.log(`    - Password: [Được cấu hình qua SEED_ADMIN_PASSWORD trong file .env]`);

    const adminHash = await bcrypt.hash(adminRawPassword, 12);

    const [existingAdmin] = await connection.query(
      'SELECT user_id FROM users WHERE email = ?',
      [adminEmail]
    );

    let adminId;
    if (existingAdmin.length > 0) {
      adminId = existingAdmin[0].user_id;
      await connection.query(
        `UPDATE users SET name = ?, password_hash = ?, role = 'ADMIN', status = 'ACTIVE' WHERE user_id = ?`,
        [adminName, adminHash, adminId]
      );
      console.log(`    -> Đã cập nhật tài khoản Admin hiện có (user_id = ${adminId}).`);
    } else {
      const [insertRes] = await connection.query(
        `INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, 'ADMIN', 'ACTIVE')`,
        [adminName, adminEmail, adminHash]
      );
      adminId = insertRes.insertId;
      console.log(`    -> Đã tạo tài khoản Admin mới (user_id = ${adminId}).`);
    }

    // ---------------------------------------------------------------
    // 2. Tạo dữ liệu Demo mẫu nếu có cờ --demo
    // ---------------------------------------------------------------
    if (isDemo) {
      console.log(`\n[2] Đang nạp dữ liệu Demo mẫu cho tài khoản test...`);
      const demoEmail = 'demo@timeflow.local';
      const demoHash = await bcrypt.hash('Demo@123456', 12);

      let demoId;
      const [existingDemo] = await connection.query(
        'SELECT user_id FROM users WHERE email = ?',
        [demoEmail]
      );

      if (existingDemo.length > 0) {
        demoId = existingDemo[0].user_id;
        console.log(`    -> Tìm thấy người dùng demo có sẵn (user_id = ${demoId}).`);
      } else {
        const [demoRes] = await connection.query(
          `INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, 'USER', 'ACTIVE')`,
          ['Người Dùng Demo', demoEmail, demoHash]
        );
        demoId = demoRes.insertId;
        console.log(`    -> Đã tạo người dùng demo (user_id = ${demoId}, email = ${demoEmail}).`);
      }

      // 2.1 Tạo danh mục cho user demo
      const sampleCats = [
        { name: 'Học tập', color: '#6366f1', type: 'EVENT' },
        { name: 'Làm việc', color: '#0ea5e9', type: 'EVENT' },
        { name: 'Sức khỏe', color: '#10b981', type: 'EVENT' },
        { name: 'Dự án', color: '#ec4899', type: 'TASK' },
        { name: 'Cá nhân', color: '#f59e0b', type: 'TASK' }
      ];

      const catMap = {};
      for (const cat of sampleCats) {
        try {
          const [catRes] = await connection.query(
            `INSERT INTO categories (user_id, name, color, category_type, is_default)
             VALUES (?, ?, ?, ?, TRUE)
             ON DUPLICATE KEY UPDATE category_id=LAST_INSERT_ID(category_id)`,
            [demoId, cat.name, cat.color, cat.type]
          );
          catMap[`${cat.name}_${cat.type}`] = catRes.insertId;
        } catch (_) {}
      }

      // 2.2 Tạo một số sự kiện mẫu
      const now = new Date();
      const formatDate = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

      const ev1Start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0);
      const ev1End = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 11, 0, 0);

      const ev2Start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 14, 0, 0);
      const ev2End = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 16, 0, 0);

      await connection.query(
        `INSERT INTO events (user_id, category_id, title, description, location, start_at, end_at, priority, status)
         VALUES 
         (?, ?, 'Họp nhóm môn Thực tập cơ sở ngành', 'Thảo luận báo cáo và chuẩn bị slide demo', 'Thư viện HaUI', ?, ?, 'HIGH', 'SCHEDULED'),
         (?, ?, 'Tập thể dục chiều', 'Chạy bộ và rèn luyện thể lực', 'Công viên', ?, ?, 'MEDIUM', 'SCHEDULED')
         ON DUPLICATE KEY UPDATE event_id=event_id`,
        [
          demoId, catMap['Học tập_EVENT'] || null, formatDate(ev1Start), formatDate(ev1End),
          demoId, catMap['Sức khỏe_EVENT'] || null, formatDate(ev2Start), formatDate(ev2End)
        ]
      );

      // 2.3 Tạo các nhiệm vụ mẫu theo Ma trận Eisenhower
      const dueTomorrow = new Date(now.getTime() + 24 * 3600 * 1000);
      await connection.query(
        `INSERT INTO tasks (user_id, category_id, title, description, due_at, priority, status)
         VALUES
         (?, ?, 'Hoàn thiện Chương 3 Báo cáo', 'Bổ sung kết quả kiểm thử và ảnh chụp màn hình', ?, 'HIGH', 'IN_PROGRESS'),
         (?, ?, 'Đọc tài liệu Google Gemini API', 'Tìm hiểu cấu trúc prompt tối ưu bóc tách JSON', ?, 'MEDIUM', 'PENDING'),
         (?, ?, 'Dọn dẹp hòm thư điện tử', 'Xóa các email quảng cáo và spam', NULL, 'LOW', 'COMPLETED')
         ON DUPLICATE KEY UPDATE task_id=task_id`,
        [
          demoId, catMap['Dự án_TASK'] || null, formatDate(dueTomorrow),
          demoId, catMap['Dự án_TASK'] || null, formatDate(dueTomorrow),
          demoId, catMap['Cá nhân_TASK'] || null
        ]
      );

      // 2.4 Tạo thông báo mẫu
      await connection.query(
        `INSERT INTO notifications (user_id, title, message, is_read)
         VALUES
         (?, 'Chào mừng đến với TimeFlow!', 'Hệ thống quản lý thời gian biểu cá nhân tích hợp AI đã sẵn sàng phục vụ bạn.', TRUE),
         (?, 'Nhắc nhở hạn nộp', 'Bạn có 1 nhiệm vụ quan trọng sắp đến hạn trong 24 giờ tới.', FALSE)`,
        [demoId, demoId]
      );

      console.log('    -> Đã tạo dữ liệu demo mẫu hoàn tất cho tài khoản demo@timeflow.local.');
    }

    console.log('\n========================================================');
    console.log('[THÀNH CÔNG] Quá trình seed dữ liệu hoàn tất!');
    console.log('Thông tin đăng nhập Admin:');
    console.log(`- Email:    ${adminEmail}`);
    console.log(`- Password: ${adminRawPassword}`);
    if (isDemo) {
      console.log('\nThông tin tài khoản Demo:');
      console.log('- Email:    demo@timeflow.local');
      console.log('- Password: Demo@123456');
    }
    console.log('========================================================');
  } catch (seedErr) {
    console.error('[LỖI TRONG QUÁ TRÌNH SEED]', seedErr);
  } finally {
    await connection.end();
  }
}

runSeed();
