/**
 * routes/export.js
 * Xuất dữ liệu lịch trình người dùng ra định dạng chuẩn iCalendar (.ics - RFC 5545)
 * Dùng để nhập/đồng bộ vào Google Calendar, Apple Calendar, Outlook...
 */
'use strict';

const express = require('express');
const router = express.Router();

const getDb = (req) => req.db;

/**
 * Format Date thành định dạng UTC iCalendar: YYYYMMDDTHHmmssZ
 */
function formatIcsDate(dateInput) {
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return (
    d.getUTCFullYear() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    'T' +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    'Z'
  );
}

/**
 * Escape các ký tự đặc biệt theo chuẩn iCalendar
 */
function escapeIcsText(text) {
  if (!text) return '';
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/**
 * GET /api/export/ics
 * Tải file timeflow-calendar.ics chứa toàn bộ sự kiện của người dùng
 */
router.get('/ics', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;

    const [events] = await db.promise().query(
      `SELECT event_id, title, description, location, start_at, end_at, priority, status, created_at
       FROM events
       WHERE user_id = ? AND status != 'CANCELLED'
       ORDER BY start_at ASC`,
      [userId]
    );

    const nowIcs = formatIcsDate(new Date());

    let icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//TimeFlow//Personal Schedule Management//VI',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:TimeFlow Calendar',
      'X-WR-TIMEZONE:Asia/Ho_Chi_Minh'
    ];

    for (const ev of events) {
      const dtStart = formatIcsDate(ev.start_at);
      const dtEnd = formatIcsDate(ev.end_at);
      if (!dtStart || !dtEnd) continue;

      icsContent.push('BEGIN:VEVENT');
      icsContent.push(`UID:event-${ev.event_id}@timeflow.local`);
      icsContent.push(`DTSTAMP:${nowIcs}`);
      icsContent.push(`DTSTART:${dtStart}`);
      icsContent.push(`DTEND:${dtEnd}`);
      icsContent.push(`SUMMARY:${escapeIcsText(ev.title)}`);
      if (ev.description) {
        icsContent.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
      }
      if (ev.location) {
        icsContent.push(`LOCATION:${escapeIcsText(ev.location)}`);
      }
      icsContent.push(`STATUS:${ev.status === 'COMPLETED' ? 'COMPLETED' : 'CONFIRMED'}`);
      icsContent.push('END:VEVENT');
    }

    icsContent.push('END:VCALENDAR');

    const resultString = icsContent.join('\r\n');

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="timeflow-calendar.ics"');
    return res.send(resultString);
  } catch (error) {
    console.error('[GET /export/ics]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xuất file lịch.' });
  }
});

module.exports = router;
