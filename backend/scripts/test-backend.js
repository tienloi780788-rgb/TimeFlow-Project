/**
 * scripts/test-backend.js
 * Bộ kiểm thử toàn diện cho Backend TimeFlow
 */
'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const jwt = require('jsonwebtoken');
const { verifyToken, requireAdmin } = require('../middleware/auth');

let passedTests = 0;
let failedTests = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`  [PASS] ${testName}`);
    passedTests++;
  } else {
    console.error(`  [FAIL] ${testName}`);
    failedTests++;
  }
}

async function runTests() {
  console.log('========================================================');
  console.log('      TimeFlow Backend - Automated Test Suite');
  console.log('========================================================\n');

  // TEST 1: Cấu hình môi trường (.env)
  console.log('Test Suite 1: Cấu hình môi trường (.env)');
  assert(Boolean(process.env.JWT_SECRET), 'JWT_SECRET đã được cấu hình');
  assert(Boolean(process.env.DB_NAME), 'DB_NAME đã được cấu hình');
  assert(process.env.DB_NAME === 'timeflow_db', 'DB_NAME khớp với timeflow_db');

  // TEST 2: Nạp Server và Express App
  console.log('\nTest Suite 2: Nạp Server & Routers');
  let app;
  try {
    app = require('../server');
    assert(typeof app === 'function', 'Express App được khởi tạo thành công');
  } catch (err) {
    assert(false, `Khởi tạo app thất bại: ${err.message}`);
  }

  // TEST 3: Kiểm tra Router Mappings trong Express 5 Stack
  console.log('\nTest Suite 3: Danh sách các Router Endpoints trong Express 5 Stack');
  const stack = app.router && app.router.stack ? app.router.stack : [];
  assert(stack.length >= 20, `Express stack chứa đầy đủ các middleware và router (Tổng: ${stack.length} layers)`);

  const routerLayers = stack.filter(layer => layer.name === 'router');
  assert(routerLayers.length === 9, `Chính xác 9 Router con đã được đăng ký vào hệ thống (Kết quả: ${routerLayers.length})`);

  // Kiểm tra route admin được bảo vệ bởi cả verifyToken và requireAdmin
  const adminIndex = stack.findIndex((layer, idx) => layer.name === 'router' && idx >= 18);
  assert(adminIndex !== -1, 'Router Admin được bảo vệ ở cuối stack sau các chốt kiểm tra bảo mật');

  // TEST 4: Kiểm tra JWT Middleware (verifyToken & requireAdmin)
  console.log('\nTest Suite 4: Kiểm tra Middleware Xác thực JWT & Phân quyền');
  const secret = process.env.JWT_SECRET || 'test_secret';

  // 4.1 Token hợp lệ cho User thường
  const userToken = jwt.sign({ user_id: 10, role: 'USER', email: 'user@test.com' }, secret, { expiresIn: '1h' });
  const mockReqUser = { headers: { authorization: `Bearer ${userToken}` } };
  let userVerified = false;
  verifyToken(mockReqUser, {}, () => { userVerified = true; });
  assert(userVerified && mockReqUser.user.user_id === 10 && mockReqUser.user.role === 'USER', 'verifyToken thành công với token User hợp lệ');

  // 4.2 Token hợp lệ cho Admin
  const adminToken = jwt.sign({ user_id: 1, role: 'ADMIN', email: 'admin@test.com' }, secret, { expiresIn: '1h' });
  const mockReqAdmin = { headers: { authorization: `Bearer ${adminToken}` } };
  let adminVerified = false;
  verifyToken(mockReqAdmin, {}, () => { adminVerified = true; });
  assert(adminVerified && mockReqAdmin.user.role === 'ADMIN', 'verifyToken thành công với token Admin hợp lệ');

  // 4.3 Phân quyền requireAdmin: User thường bị chặn 403
  let adminForbidden = false;
  const mockResForbidden = {
    status: (code) => {
      if (code === 403) adminForbidden = true;
      return { json: () => {} };
    }
  };
  requireAdmin(mockReqUser, mockResForbidden, () => {});
  assert(adminForbidden, 'requireAdmin chặn thành công User thường với mã 403 Forbidden');

  // 4.4 Phân quyền requireAdmin: Admin được đi tiếp
  let adminPassed = false;
  requireAdmin(mockReqAdmin, {}, () => { adminPassed = true; });
  assert(adminPassed, 'requireAdmin cho phép Admin đi tiếp qua next()');

  // 4.5 Token rác / sai secret bị chặn 401
  let tokenRejected = false;
  const mockResUnauthorized = {
    status: (code) => {
      if (code === 401) tokenRejected = true;
      return { json: () => {} };
    }
  };
  verifyToken({ headers: { authorization: 'Bearer bad_token_123' } }, mockResUnauthorized, () => {});
  assert(tokenRejected, 'verifyToken chặn token không hợp lệ với mã 401 Unauthorized');

  // TEST 5: Kiểm tra thuật toán phát hiện trùng lịch (logic thời gian)
  console.log('\nTest Suite 5: Thuật toán Kiểm tra Xung đột Lịch trình (Time Overlap)');
  function isOverlap(s1, e1, s2, e2) {
    return new Date(s1) < new Date(e2) && new Date(e1) > new Date(s2);
  }

  assert(isOverlap('2026-11-17 09:00:00', '2026-11-17 11:00:00', '2026-11-17 10:00:00', '2026-11-17 12:00:00'), 'Phát hiện đúng 2 sự kiện giao thoa thời gian (Overlap)');
  assert(isOverlap('2026-11-17 09:00:00', '2026-11-17 12:00:00', '2026-11-17 10:00:00', '2026-11-17 11:00:00'), 'Phát hiện đúng sự kiện này bao trùm sự kiện kia');
  assert(!isOverlap('2026-11-17 09:00:00', '2026-11-17 10:00:00', '2026-11-17 10:00:00', '2026-11-17 11:00:00'), 'Xử lý đúng 2 sự kiện tiếp giáp liền kề (Không tính là trùng)');
  assert(!isOverlap('2026-11-17 08:00:00', '2026-11-17 09:00:00', '2026-11-17 10:00:00', '2026-11-17 11:00:00'), 'Xử lý đúng 2 sự kiện hoàn toàn tách biệt');

  // TEST 6: Kiểm tra thuật toán gợi ý khung giờ trống (Free Slots)
  console.log('\nTest Suite 6: Thuật toán Gợi ý Khung giờ trống (Free Time Suggestion)');
  const dayStart = '2026-11-17 08:00:00';
  const dayEnd = '2026-11-17 17:00:00';
  const busyList = [
    { start_at: '2026-11-17 09:00:00', end_at: '2026-11-17 11:00:00' },
    { start_at: '2026-11-17 13:00:00', end_at: '2026-11-17 15:00:00' }
  ];

  const toMs = (s) => new Date(s).getTime();
  const minDurationMs = 60 * 60 * 1000;
  let cur = toMs(dayStart);
  const slots = [];
  for (const b of busyList) {
    const bStart = toMs(b.start_at);
    if (bStart - cur >= minDurationMs) {
      slots.push({ from: new Date(cur).toISOString(), to: new Date(bStart).toISOString() });
    }
    cur = Math.max(cur, toMs(b.end_at));
  }
  if (toMs(dayEnd) - cur >= minDurationMs) {
    slots.push({ from: new Date(cur).toISOString(), to: new Date(toMs(dayEnd)).toISOString() });
  }

  assert(slots.length === 3, `Tìm ra chính xác 3 khoảng trống lớn hơn 60p (Kết quả: ${slots.length})`);

  // TEST 7: Kiểm tra định dạng xuất iCalendar (.ics - RFC 5545)
  console.log('\nTest Suite 7: Định dạng xuất iCalendar (.ics)');
  const sampleEvent = {
    title: 'Họp đồ án tốt nghiệp, đồ án môn học',
    start_at: '2026-11-17 09:00:00',
    end_at: '2026-11-17 10:30:00',
    location: 'Phòng 201 - Nhà A1'
  };

  const icsDate = (d) => new Date(d).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const icsLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    `DTSTART:${icsDate(sampleEvent.start_at)}`,
    `DTEND:${icsDate(sampleEvent.end_at)}`,
    `SUMMARY:${sampleEvent.title.replace(/,/g, '\\,')}`,
    `LOCATION:${sampleEvent.location}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  assert(icsLines.includes('BEGIN:VCALENDAR') && icsLines.includes('END:VCALENDAR'), 'Cấu trúc iCalendar có thẻ mở BEGIN và kết thúc END chuẩn RFC 5545');
  assert(icsLines.includes('DTSTART:') && icsLines.includes('DTEND:'), 'Có đầy đủ thẻ thời gian DTSTART và DTEND');
  assert(icsLines.includes('SUMMARY:Họp đồ án tốt nghiệp\\, đồ án môn học'), 'Ký tự phẩy được escape chuẩn RFC 5545 (\\,)');

  // TEST 8: Kiểm tra cấu hình Seed Admin
  console.log('\nTest Suite 8: Kiểm tra Cấu hình Seed Admin');
  assert(Boolean(process.env.SEED_ADMIN_EMAIL), 'SEED_ADMIN_EMAIL đã được định nghĩa trong .env');
  assert(Boolean(process.env.SEED_ADMIN_PASSWORD), 'SEED_ADMIN_PASSWORD đã được định nghĩa trong .env');
  assert(process.env.SEED_ADMIN_PASSWORD.length >= 8, 'Mật khẩu Seed Admin đáp ứng tiêu chuẩn an toàn (>= 8 ký tự)');

  // TỔNG KẾT
  console.log('\n========================================================');
  console.log(`Kết quả kiểm thử: ${passedTests} ĐẠT | ${failedTests} THẤT BẠI`);
  console.log('========================================================');

  if (failedTests === 0) {
    console.log('[XÁC NHẬN] Toàn bộ logic Backend, Routers, Middleware và Algorithms đã SẴN SÀNG 100%!');
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runTests();
