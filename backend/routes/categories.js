/**
 * routes/categories.js
 * CRUD danh mục (categories) cho Events và Tasks.
 * Mỗi user có danh mục riêng. Danh mục mặc định không được xóa.
 */
'use strict';

const express = require('express');
const router  = express.Router();

const getDb = (req) => req.db;

const VALID_TYPES = ['EVENT', 'TASK'];

// ----------------------------------------------------------------
// GET /api/categories?type=EVENT|TASK
// ----------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const { type } = req.query;

    let sql    = 'SELECT * FROM categories WHERE user_id = ?';
    const params = [userId];

    if (type && VALID_TYPES.includes(type.toUpperCase())) {
      sql += ' AND category_type = ?';
      params.push(type.toUpperCase());
    }
    sql += ' ORDER BY is_default DESC, name ASC';

    let [rows] = await db.promise().query(sql, params);

    // Nếu user chưa có danh mục nào, tự động tạo các danh mục mặc định
    if (rows.length === 0) {
      const defaults = [
        { name: 'Học tập',  color: '#6366f1', type: 'EVENT' },
        { name: 'Làm việc', color: '#0ea5e9', type: 'EVENT' },
        { name: 'Sức khỏe', color: '#10b981', type: 'EVENT' },
        { name: 'Giải trí', color: '#f59e0b', type: 'EVENT' },
        { name: 'Dự án',    color: '#ec4899', type: 'TASK' },
        { name: 'Cá nhân',  color: '#8b5cf6', type: 'TASK' }
      ];
      for (const cat of defaults) {
        try {
          await db.promise().query(
            `INSERT IGNORE INTO categories (user_id, name, color, category_type, is_default)
             VALUES (?, ?, ?, ?, TRUE)`,
            [userId, cat.name, cat.color, cat.type]
          );
        } catch {}
      }
      [rows] = await db.promise().query(sql, params);
    }

    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[GET /categories]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// POST /api/categories
// Body: { name, color, category_type }
// ----------------------------------------------------------------
router.post('/', async (req, res) => {
  try {
    const db     = getDb(req);
    const userId = req.user.user_id;
    const { name, color, category_type } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Tên danh mục không được để trống.' });
    }
    if (!category_type || !VALID_TYPES.includes(category_type.toUpperCase())) {
      return res.status(400).json({ success: false, message: 'Loại danh mục phải là EVENT hoặc TASK.' });
    }

    const catColor = /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#808080';
    const catType  = category_type.toUpperCase();

    const [result] = await db.promise().query(
      `INSERT INTO categories (user_id, name, color, category_type, is_default)
       VALUES (?, ?, ?, ?, FALSE)`,
      [userId, name.trim(), catColor, catType]
    );

    return res.status(201).json({
      success: true,
      message: 'Tạo danh mục thành công.',
      data: { category_id: result.insertId, user_id: userId, name: name.trim(), color: catColor, category_type: catType, is_default: false }
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: 'Danh mục này đã tồn tại.' });
    }
    console.error('[POST /categories]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// PUT /api/categories/:id
// Body: { name, color }
// ----------------------------------------------------------------
router.put('/:id', async (req, res) => {
  try {
    const db         = getDb(req);
    const userId     = req.user.user_id;
    const categoryId = req.params.id;
    const { name, color } = req.body;

    // Kiểm tra danh mục tồn tại & thuộc về user
    const [rows] = await db.promise().query(
      'SELECT * FROM categories WHERE category_id = ? AND user_id = ?',
      [categoryId, userId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy danh mục.' });
    }

    const current   = rows[0];
    const newName   = (name && name.trim()) ? name.trim() : current.name;
    const newColor  = /^#[0-9A-Fa-f]{6}$/.test(color) ? color : current.color;

    await db.promise().query(
      'UPDATE categories SET name = ?, color = ? WHERE category_id = ? AND user_id = ?',
      [newName, newColor, categoryId, userId]
    );

    return res.json({
      success: true,
      message: 'Cập nhật danh mục thành công.',
      data: { ...current, name: newName, color: newColor }
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: 'Tên danh mục đã tồn tại.' });
    }
    console.error('[PUT /categories/:id]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

// ----------------------------------------------------------------
// DELETE /api/categories/:id
// Danh mục mặc định (is_default=TRUE) không được xóa.
// ----------------------------------------------------------------
router.delete('/:id', async (req, res) => {
  try {
    const db         = getDb(req);
    const userId     = req.user.user_id;
    const categoryId = req.params.id;

    const [rows] = await db.promise().query(
      'SELECT * FROM categories WHERE category_id = ? AND user_id = ?',
      [categoryId, userId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy danh mục.' });
    }
    if (rows[0].is_default) {
      return res.status(403).json({ success: false, message: 'Không thể xóa danh mục mặc định.' });
    }

    await db.promise().query(
      'DELETE FROM categories WHERE category_id = ? AND user_id = ?',
      [categoryId, userId]
    );

    return res.json({ success: true, message: 'Đã xóa danh mục thành công.' });
  } catch (err) {
    console.error('[DELETE /categories/:id]', err);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

module.exports = router;
