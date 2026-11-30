/**
 * routes/events.js
 * CRUD sự kiện + phát hiện xung đột lịch + gợi ý giờ trống.
 */
'use strict';

const express = require('express');
const router  = express.Router();

const getDb = (req) => req.db;

const VALID_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'];
const VALID_STATUSES   = ['SCHEDULED', 'COMPLETED', 'CANCELLED'];

// ----------------------------------------------------------------
// GET /api/events?from=&to=&status=&priority=&category_id=
// ----------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const { status, priority, category_id, from, to } = req.query;

    let sql = `
      SELECT e.event_id, e.user_id, e.category_id, e.title, e.description,
             e.location,
             DATE_FORMAT(e.start_at, '%Y-%m-%d %H:%i:%s') AS start_at,
             DATE_FORMAT(e.end_at, '%Y-%m-%d %H:%i:%s') AS end_at,
             e.priority, e.status,
             e.created_at, e.updated_at,
             c.name  AS category_name,
             c.color AS category_color
      FROM events e
      LEFT JOIN categories c ON e.category_id = c.category_id
      WHERE e.user_id = ?
    `;
    const params = [userId];

    if (status   && VALID_STATUSES.includes(status.toUpperCase()))     { sql += ' AND e.status = ?';      params.push(status.toUpperCase()); }
    if (priority && VALID_PRIORITIES.includes(priority.toUpperCase())) { sql += ' AND e.priority = ?';    params.push(priority.toUpperCase()); }
    if (category_id)  { sql += ' AND e.category_id = ?'; params.push(category_id); }
    if (from)         { sql += ' AND e.end_at >= ?';      params.push(from); }
    if (to)           { sql += ' AND e.start_at <= ?';    params.push(to); }

    sql += ' ORDER BY e.start_at ASC';

    const [rows] = await db.promise().query(sql, params);
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[GET /events]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// GET /api/events/check-conflicts?start_at=&end_at=&exclude_id=
// Kiểm tra xung đột trước khi tạo / cập nhật (phải đứng trước /:id)
// ----------------------------------------------------------------
router.get('/check-conflicts', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const { start_at, end_at, exclude_id } = req.query;

    if (!start_at || !end_at) {
      return res.status(400).json({ success: false, message: 'Cần cung cấp start_at và end_at.' });
    }

    const conflicts = await detectConflicts(db, userId, start_at, end_at, exclude_id || null);
    return res.json({ success: true, has_conflict: conflicts.length > 0, conflicts });
  } catch (err) {
    console.error('[GET /events/check-conflicts]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// GET /api/events/free-slots?date=YYYY-MM-DD&duration=60
// Gợi ý các block giờ trống liên tiếp đúng bằng duration từ max(00:00, hiện tại) đến 23:59
// ----------------------------------------------------------------
router.get('/free-slots', async (req, res) => {
  try {
    const db       = getDb(req);
    const userId   = req.user.user_id;
    const { date, duration } = req.query;

    if (!date) {
      return res.status(400).json({ success: false, message: 'Cần cung cấp tham số date (YYYY-MM-DD).' });
    }

    const durationMins = parseInt(duration || '60', 10);
    if (durationMins < 5 || durationMins > 480) {
      return res.status(400).json({ success: false, message: 'duration phải từ 5 đến 480 phút.' });
    }

    const dayOriginMs = parseDateTime(`${date} 00:00:00`);
    const dayEndStr   = `${date} 23:59:59`;
    const dayEndMs    = parseDateTime(dayEndStr) + 1000; // Tròn 24:00:00 để đủ block cuối ngày

    // Mốc bắt đầu = max(00:00 của ngày được chọn, thời điểm hiện tại bỏ phần giây)
    const now = new Date();
    now.setSeconds(0, 0);
    const effectiveStartMs = Math.max(dayOriginMs, now.getTime());

    // Nếu là ngày quá khứ hoặc thời gian còn lại trong ngày nhỏ hơn thời lượng yêu cầu
    if (effectiveStartMs + durationMins * 60 * 1000 > dayEndMs) {
      return res.json({ success: true, date, duration_minutes: durationMins, data: [] });
    }

    const effectiveStartStr = formatDateTime(effectiveStartMs);

    // Lấy tất cả sự kiện trùng với khoảng [effectiveStartStr, dayEndStr]
    const [events] = await db.promise().query(
      `SELECT title,
              DATE_FORMAT(start_at, '%Y-%m-%d %H:%i:%s') AS start_at,
              DATE_FORMAT(end_at, '%Y-%m-%d %H:%i:%s') AS end_at
       FROM events
       WHERE user_id = ? AND status != 'CANCELLED'
         AND start_at < ? AND end_at > ?
       ORDER BY start_at ASC`,
      [userId, dayEndStr, effectiveStartStr]
    );

    const freeSlots = computeFreeSlots(effectiveStartStr, dayEndStr, events, durationMins);
    return res.json({ success: true, date, duration_minutes: durationMins, data: freeSlots });
  } catch (err) {
    console.error('[GET /events/free-slots]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// GET /api/events/:id
// ----------------------------------------------------------------
router.get('/:id', async (req, res) => {
  try {
    const db      = getDb(req);
    const userId  = req.user.user_id;
    const eventId = req.params.id;

    if (!/^\d+$/.test(eventId)) {
      return res.status(400).json({ success: false, message: 'ID sự kiện không hợp lệ.' });
    }

    const [rows] = await db.promise().query(
      `SELECT e.event_id, e.user_id, e.category_id, e.title, e.description,
              e.location,
              DATE_FORMAT(e.start_at, '%Y-%m-%d %H:%i:%s') AS start_at,
              DATE_FORMAT(e.end_at, '%Y-%m-%d %H:%i:%s') AS end_at,
              e.priority, e.status, e.created_at, e.updated_at,
              c.name AS category_name, c.color AS category_color
       FROM events e
       LEFT JOIN categories c ON e.category_id = c.category_id
       WHERE e.event_id = ? AND e.user_id = ?`,
      [eventId, userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy sự kiện.' });
    }
    return res.json({ success: true, data: rows[0] });
  } catch (err) {
    console.error('[GET /events/:id]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// POST /api/events
// Body: { title, description, location, category_id, start_at, end_at, priority, status }
// ----------------------------------------------------------------
router.post('/', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const { title, description, location, category_id, start_at, end_at, priority, status } = req.body;

    // Validation
    if (!title || !title.trim()) return res.status(400).json({ success: false, message: 'Tiêu đề sự kiện không được để trống.' });
    if (!start_at || !end_at)    return res.status(400).json({ success: false, message: 'Thời gian bắt đầu và kết thúc là bắt buộc.' });

    const startDate = new Date(start_at);
    const endDate   = new Date(end_at);
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Định dạng thời gian không hợp lệ.' });
    }
    if (endDate <= startDate) {
      return res.status(400).json({ success: false, message: 'Thời gian kết thúc phải sau thời gian bắt đầu.' });
    }

    const eventPriority = VALID_PRIORITIES.includes(String(priority || '').toUpperCase())
      ? priority.toUpperCase() : 'MEDIUM';
    const eventStatus   = VALID_STATUSES.includes(String(status || '').toUpperCase())
      ? status.toUpperCase() : 'SCHEDULED';

    // Kiểm tra xung đột lịch
    const conflicts = await detectConflicts(db, userId, start_at, end_at, null);

    const [result] = await db.promise().query(
      `INSERT INTO events (user_id, category_id, title, description, location, start_at, end_at, priority, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, category_id || null, title.trim(), description || null, location || null,
       start_at, end_at, eventPriority, eventStatus]
    );

    const response = {
      success: true,
      message: 'Tạo sự kiện thành công.',
      data: { event_id: result.insertId, user_id: userId, title: title.trim(), start_at, end_at,
               priority: eventPriority, status: eventStatus, category_id: category_id || null }
    };

    if (conflicts.length > 0) {
      response.warning = 'Sự kiện bị trùng lịch với ' + conflicts.length + ' sự kiện khác.';
      response.conflicts = conflicts;
    }

    return res.status(201).json(response);
  } catch (err) {
    console.error('[POST /events]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// PUT /api/events/:id
// Body: { title, description, location, category_id, start_at, end_at, priority, status }
// ----------------------------------------------------------------
router.put('/:id', async (req, res) => {
  try {
    const db      = getDb(req);
    const userId  = req.user.user_id;
    const eventId = req.params.id;

    if (!/^\d+$/.test(eventId)) {
      return res.status(400).json({ success: false, message: 'ID sự kiện không hợp lệ.' });
    }
    const { title, description, location, category_id, start_at, end_at, priority, status } = req.body;

    const [existing] = await db.promise().query(
      'SELECT * FROM events WHERE event_id = ? AND user_id = ?',
      [eventId, userId]
    );
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy sự kiện.' });
    }

    const cur = existing[0];
    const newTitle    = (title !== undefined)       ? title.trim()          : cur.title;
    const newDesc     = (description !== undefined) ? description           : cur.description;
    const newLoc      = (location !== undefined)    ? location              : cur.location;
    const newCat      = (category_id !== undefined) ? category_id           : cur.category_id;
    const newStart    = (start_at !== undefined)    ? start_at              : cur.start_at;
    const newEnd      = (end_at !== undefined)      ? end_at                : cur.end_at;
    const newPriority = (priority && VALID_PRIORITIES.includes(priority.toUpperCase()))
      ? priority.toUpperCase() : cur.priority;
    const newStatus   = (status && VALID_STATUSES.includes(status.toUpperCase()))
      ? status.toUpperCase() : cur.status;

    if (new Date(newEnd) <= new Date(newStart)) {
      return res.status(400).json({ success: false, message: 'Thời gian kết thúc phải sau thời gian bắt đầu.' });
    }

    // Kiểm tra xung đột (loại trừ chính sự kiện đang sửa)
    const conflicts = await detectConflicts(db, userId, newStart, newEnd, eventId);

    await db.promise().query(
      `UPDATE events SET category_id=?, title=?, description=?, location=?,
                        start_at=?, end_at=?, priority=?, status=?
       WHERE event_id=? AND user_id=?`,
      [newCat || null, newTitle, newDesc, newLoc, newStart, newEnd, newPriority, newStatus, eventId, userId]
    );

    const response = {
      success: true,
      message: 'Cập nhật sự kiện thành công.',
      data: { event_id: Number(eventId), title: newTitle, start_at: newStart, end_at: newEnd,
               priority: newPriority, status: newStatus }
    };
    if (conflicts.length > 0) {
      response.warning   = 'Thời gian mới bị trùng với ' + conflicts.length + ' sự kiện khác.';
      response.conflicts = conflicts;
    }

    return res.json(response);
  } catch (err) {
    console.error('[PUT /events/:id]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// DELETE /api/events/:id
// ----------------------------------------------------------------
router.delete('/:id', async (req, res) => {
  try {
    const db      = getDb(req);
    const userId  = req.user.user_id;
    const eventId = req.params.id;

    if (!/^\d+$/.test(eventId)) {
      return res.status(400).json({ success: false, message: 'ID sự kiện không hợp lệ.' });
    }

    const [result] = await db.promise().query(
      'DELETE FROM events WHERE event_id = ? AND user_id = ?',
      [eventId, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy sự kiện.' });
    }
    return res.json({ success: true, message: 'Đã xóa sự kiện thành công.', event_id: Number(eventId) });
  } catch (err) {
    console.error('[DELETE /events/:id]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------

/**
 * Phát hiện xung đột lịch: trả về danh sách event trùng thời gian.
 * excludeId: event_id của chính sự kiện đang sửa (tránh tự xung đột)
 */
async function detectConflicts(db, userId, startAt, endAt, excludeId) {
  let sql = `
    SELECT event_id, title, start_at, end_at, priority, status
    FROM events
    WHERE user_id = ? AND status != 'CANCELLED'
      AND start_at < ? AND end_at > ?
  `;
  const params = [userId, endAt, startAt];

  if (excludeId) {
    sql += ' AND event_id != ?';
    params.push(excludeId);
  }

  const [rows] = await db.promise().query(sql, params);
  return rows;
}

/**
 * Tính toán các khung giờ trống trong ngày.
 */
function parseDateTime(value) {
  if (value instanceof Date) return value.getTime();
  const text = String(value).trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return new Date(text).getTime();
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] || 0)
  ).getTime();
}

function formatDateTime(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function computeFreeSlots(dayStart, dayEnd, busyEvents, durationMins) {
  const toMs  = (dt) => parseDateTime(dt);
  const toStr = (ms) => formatDateTime(ms);

  const durationMs = durationMins * 60 * 1000;
  let cursor = toMs(dayStart);
  const rawEnd = toMs(dayEnd);
  // Nếu dayEnd là 23:59:59, cho phép tính tròn tới 24:00:00 rồi hiển thị kết thúc tối đa 23:59:00 cùng ngày
  const isEndOfDay = String(dayEnd).endsWith('23:59:59');
  const end = isEndOfDay ? rawEnd + 1000 : rawEnd;
  const maxDisplayEnd = isEndOfDay ? rawEnd - 59000 : rawEnd; // 23:59:00 cùng ngày

  // Sắp xếp sự kiện theo giờ bắt đầu
  const busy = busyEvents
    .map(e => ({ start: toMs(e.start_at), end: toMs(e.end_at) }))
    .sort((a, b) => a.start - b.start);

  const freeSlots = [];

  const pushBlocksInGap = (gapStart, gapEnd) => {
    let blockStart = gapStart;
    while (blockStart + durationMs <= gapEnd) {
      const blockEnd = blockStart + durationMs;
      const displayEnd = blockEnd > maxDisplayEnd ? maxDisplayEnd : blockEnd;
      freeSlots.push({
        start: toStr(blockStart),
        end: toStr(displayEnd),
        duration_minutes: durationMins
      });
      blockStart = blockEnd;
    }
  };

  for (const event of busy) {
    const evStart = Math.min(event.start, end);
    if (cursor < evStart) {
      pushBlocksInGap(cursor, evStart);
    }
    cursor = Math.max(cursor, event.end);
    if (cursor >= end) break;
  }

  if (cursor < end) {
    pushBlocksInGap(cursor, end);
  }

  return freeSlots;
}

module.exports = router;
