/**
 * routes/ai.js
 * Tích hợp Google Gemini AI:
 * - POST /api/ai/extract-event: Bóc tách thông tin sự kiện từ ngôn ngữ tự nhiên
 * - POST /api/ai/chat: Trò chuyện và tư vấn lịch trình qua Chatbot AI
 * - GET /api/ai/status: Kiểm tra trạng thái cấu hình AI của server
 * - GET /api/ai/conversations: Lịch sử cuộc trò chuyện
 * - GET /api/ai/conversations/:id/messages: Tin nhắn trong hội thoại
 */
'use strict';

const express = require('express');
const { GoogleGenAI } = require('@google/genai');
const router = express.Router();

const getDb = (req) => req.db;

const GEMINI_MODEL = 'gemini-3.8-flash';

/**
 * Helper gọi Google Gemini API qua SDK @google/genai
 */
async function callGemini(contents, systemInstruction = '') {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { ok: false, error: 'NO_API_KEY' };
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    const config = {
      temperature: 0.4,
      maxOutputTokens: 1024
    };

    if (systemInstruction) {
      config.systemInstruction = systemInstruction;
    }

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config
    });

    const text = response && response.text;
    if (!text) {
      return { ok: false, error: 'EMPTY_RESPONSE' };
    }

    return { ok: true, text: text.trim() };
  } catch (error) {
    console.error('[Gemini API Error]', error.status || '', error.message);
    return {
      ok: false,
      error: error.status ? 'API_ERROR' : 'NETWORK_ERROR',
      status: error.status,
      message: error.message
    };
  }
}

/**
 * GET /api/ai/status
 * Cho phép Frontend kiểm tra xem AI đã được cấu hình API Key chưa
 */
router.get('/status', (req, res) => {
  const isConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== '');
  return res.status(200).json({
    success: true,
    available: isConfigured,
    message: isConfigured
      ? 'Trợ lý AI đã sẵn sàng hoạt động.'
      : 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Bạn vui lòng thêm khóa API vào file backend/.env để kích hoạt tính năng AI.'
  });
});

/**
 * POST /api/ai/extract-event
 * Body: { text }
 */
router.post('/extract-event', async (req, res) => {
  try {
    const text = req.body.text || req.body.prompt;
    if (!text || typeof text !== 'string' || text.trim() === '') {
      return res.status(400).json({ success: false, message: 'Vui lòng cung cấp văn bản miêu tả sự kiện (text).' });
    }

    if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY.trim() === '') {
      return res.status(503).json({
        success: false,
        message: 'Tính năng AI chưa khả dụng do máy chủ chưa cấu hình GEMINI_API_KEY trong file .env. Vui lòng liên hệ quản trị viên hoặc bổ sung khóa API.'
      });
    }

    const now = new Date();
    const nowIso = now.toISOString();

    const systemPrompt = `Bạn là bộ máy phân tích ngôn ngữ tự nhiên chuyên trích xuất thông tin lịch trình cho ứng dụng TimeFlow.
Thời gian tham chiếu hiện tại của hệ thống: ${nowIso} (Múi giờ Việt Nam GMT+7).
Nhiệm vụ: Phân tích câu nói của người dùng và chuyển đổi thành thông tin sự kiện dạng JSON chuẩn.
Yêu cầu bắt buộc:
1. Trả về DUY NHẤT một đối tượng JSON hợp lệ, KHÔNG bọc trong markdown backticks, KHÔNG có lời giải thích ngoài lề.
2. Cấu trúc JSON bắt buộc:
{
  "title": "Tên sự kiện ngắn gọn",
  "description": "Chi tiết bổ sung (nếu có)",
  "location": "Địa điểm diễn ra (nếu có, không có thì để rỗng)",
  "start_at": "YYYY-MM-DD HH:mm:ss",
  "end_at": "YYYY-MM-DD HH:mm:ss",
  "priority": "LOW" | "MEDIUM" | "HIGH"
}
3. Quy tắc tính giờ: Nếu người dùng không chỉ định thời lượng kết thúc, mặc định sự kiện kéo dài 60 phút từ start_at.
4. Ưu tiên: Nếu có từ 'khẩn cấp', 'gấp', 'quan trọng' -> HIGH; bình thường -> MEDIUM.`;

    const result = await callGemini([{ role: 'user', parts: [{ text: text.trim() }] }], systemPrompt);

    if (!result.ok) {
      return res.status(502).json({
        success: false,
        message: 'Không thể kết nối đến máy chủ Google Gemini. Vui lòng kiểm tra lại kết nối mạng hoặc tính hợp lệ của GEMINI_API_KEY.'
      });
    }

    try {
      const cleaned = result.text.replace(/```json/gi, '').replace(/```/g, '').trim();
      const eventData = JSON.parse(cleaned);

      if (!eventData.title || !eventData.start_at || !eventData.end_at) {
        throw new Error('Dữ liệu JSON trả về thiếu các trường bắt buộc');
      }

      return res.status(200).json({
        success: true,
        message: 'Trích xuất thông tin sự kiện thành công.',
        data: eventData
      });
    } catch (parseErr) {
      console.error('[AI Parse Error]', parseErr.message, 'Raw:', result.text);
      return res.status(422).json({
        success: false,
        message: 'AI không thể định dạng thông tin thành cấu trúc sự kiện chuẩn từ nội dung này. Vui lòng miêu tả chi tiết ngày giờ hơn.'
      });
    }
  } catch (error) {
    console.error('[POST /ai/extract-event]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xử lý AI.' });
  }
});

/**
 * POST /api/ai/chat
 * Body: { message, conversation_id }
 */
router.post('/chat', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;
    let { message, conversation_id } = req.body;

    if (!message || typeof message !== 'string' || message.trim() === '') {
      return res.status(400).json({ success: false, message: 'Nội dung tin nhắn không được để trống.' });
    }

    if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY.trim() === '') {
      return res.status(503).json({
        success: false,
        message: 'Tính năng Chatbot AI chưa khả dụng do máy chủ chưa cấu hình GEMINI_API_KEY trong file .env.'
      });
    }

    const userMessage = message.trim();

    // 1. Kiểm tra hoặc tạo cuộc hội thoại
    if (!conversation_id) {
      const convTitle = userMessage.slice(0, 50) + (userMessage.length > 50 ? '...' : '');
      const [newConv] = await db.promise().query(
        'INSERT INTO ai_conversations (user_id, title) VALUES (?, ?)',
        [userId, convTitle]
      );
      conversation_id = newConv.insertId;
    } else {
      const [existingConv] = await db.promise().query(
        'SELECT conversation_id FROM ai_conversations WHERE conversation_id = ? AND user_id = ?',
        [conversation_id, userId]
      );
      if (existingConv.length === 0) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy cuộc hội thoại hoặc bạn không có quyền truy cập.' });
      }
    }

    // 2. Lưu tin nhắn của user
    await db.promise().query(
      'INSERT INTO ai_messages (conversation_id, role, content) VALUES (?, "USER", ?)',
      [conversation_id, userMessage]
    );

    // 3. Lấy tối đa 10 tin nhắn gần nhất làm ngữ cảnh
    const [historyRows] = await db.promise().query(
      'SELECT role, content FROM ai_messages WHERE conversation_id = ? ORDER BY message_id ASC LIMIT 10',
      [conversation_id]
    );

    // 4. Lấy tóm tắt các sự kiện sắp tới của user để AI có ngữ cảnh trả lời
    const [upcomingEvents] = await db.promise().query(
      `SELECT title, start_at, end_at, location 
       FROM events 
       WHERE user_id = ? AND status != 'CANCELLED' AND end_at >= NOW()
       ORDER BY start_at ASC LIMIT 5`,
      [userId]
    );

    const eventContextText = upcomingEvents.length > 0
      ? upcomingEvents.map(e => `- ${e.title}: từ ${e.start_at} đến ${e.end_at} (${e.location || 'Chưa có địa điểm'})`).join('\n')
      : 'Không có sự kiện sắp tới.';

    const systemInstruction = `Bạn là Trợ lý AI TimeFlow chuyên về quản lý thời gian cá nhân và năng suất công việc cho người dùng.
Thông tin lịch trình sắp tới của người dùng hiện tại:
${eventContextText}

Hướng dẫn ứng xử:
- Luôn trả lời bằng tiếng Việt lịch sự, thân thiện, ngắn gọn, có cấu trúc.
- Tư vấn cách phân bổ thời gian hợp lý, giải quyết deadline bị dồn và nhắc nhở các sự kiện quan trọng.
- Tuyệt đối không tiết lộ thông tin người dùng khác.`;

    const contents = historyRows.map(h => ({
      role: h.role === 'ASSISTANT' ? 'model' : 'user',
      parts: [{ text: h.content }]
    }));

    const result = await callGemini(contents, systemInstruction);

    if (!result.ok) {
      return res.status(502).json({
        success: false,
        message: 'Không thể kết nối đến máy chủ Google Gemini. Vui lòng kiểm tra lại kết nối mạng hoặc GEMINI_API_KEY.'
      });
    }

    const assistantReply = result.text;

    // 5. Lưu tin nhắn của trợ lý vào cơ sở dữ liệu
    const [assistantMsg] = await db.promise().query(
      'INSERT INTO ai_messages (conversation_id, role, content) VALUES (?, "ASSISTANT", ?)',
      [conversation_id, assistantReply]
    );

    // 6. Cập nhật updated_at của cuộc hội thoại
    await db.promise().query('UPDATE ai_conversations SET updated_at = NOW() WHERE conversation_id = ?', [conversation_id]);

    return res.status(200).json({
      success: true,
      conversation_id,
      reply: assistantReply,
      message_id: assistantMsg.insertId
    });
  } catch (error) {
    console.error('[POST /ai/chat]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xử lý hội thoại AI.' });
  }
});

/**
 * GET /api/ai/conversations
 */
router.get('/conversations', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;

    const [rows] = await db.promise().query(
      'SELECT conversation_id, title, created_at, updated_at FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC',
      [userId]
    );

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    console.error('[GET /ai/conversations]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

/**
 * GET /api/ai/conversations/:id/messages
 */
router.get('/conversations/:id/messages', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;
    const conversationId = req.params.id;

    const [conv] = await db.promise().query(
      'SELECT conversation_id FROM ai_conversations WHERE conversation_id = ? AND user_id = ?',
      [conversationId, userId]
    );

    if (conv.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy cuộc hội thoại.' });
    }

    const [messages] = await db.promise().query(
      'SELECT message_id, role, content, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY message_id ASC',
      [conversationId]
    );

    return res.status(200).json({ success: true, data: messages });
  } catch (error) {
    console.error('[GET /ai/conversations/:id/messages]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

/**
 * DELETE /api/ai/conversations/:id
 * Xóa một cuộc trò chuyện
 */
router.delete('/conversations/:id', async (req, res) => {
  try {
    const db = getDb(req);
    const userId = req.user.user_id;
    const conversationId = req.params.id;

    const [result] = await db.promise().query(
      'DELETE FROM ai_conversations WHERE conversation_id = ? AND user_id = ?',
      [conversationId, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy cuộc hội thoại.' });
    }

    return res.status(200).json({ success: true, message: 'Đã xóa cuộc hội thoại thành công.' });
  } catch (error) {
    console.error('[DELETE /ai/conversations/:id]', error);
    return res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
  }
});

module.exports = router;
