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

const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash'
];
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2000;
const OVERLOADED_MESSAGE = '⚠️ Trợ lý AI hiện đang quá tải, vui lòng thử lại sau ít phút.';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Lấy thời gian hiện tại theo múi giờ Việt Nam (GMT+7) và khung giờ mặc định gần nhất
 */
function getVietnamNowInfo() {
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) =>
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;

  const formatted = fmt(vnTime);
  const weekdays = ['Chủ Nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  const weekday = weekdays[vnTime.getUTCDay()];

  // Tính khung giờ mặc định gần nhất (giờ tròn kế tiếp, nếu >= 22h thì 08:00 sáng mai)
  const defStart = new Date(vnTime.getTime());
  if (defStart.getUTCHours() >= 22) {
    defStart.setUTCDate(defStart.getUTCDate() + 1);
    defStart.setUTCHours(8, 0, 0, 0);
  } else {
    defStart.setUTCHours(defStart.getUTCHours() + 1, 0, 0, 0);
  }
  const defEnd = new Date(defStart.getTime() + 60 * 60 * 1000);
  const tomorrow = new Date(vnTime.getTime());
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  tomorrow.setUTCHours(23, 59, 59, 0);

  return {
    formatted,
    weekday,
    defaultStart: fmt(defStart),
    defaultEnd: fmt(defEnd),
    defaultUrgentDue: fmt(tomorrow)
  };
}

/**
 * Bóc tách block <ACTION>{...}</ACTION> từ câu trả lời AI (nếu có)
 */
function extractProposedAction(rawText) {
  if (!rawText) return { cleanText: '', action: null };

  const match = rawText.match(/<ACTION>([\s\S]*?)<\/ACTION>/i);
  if (!match) {
    return { cleanText: rawText.trim(), action: null };
  }

  const cleanText = rawText.replace(/<ACTION>[\s\S]*?<\/ACTION>/i, '').trim();
  let action = null;

  try {
    const jsonStr = match[1].replace(/```json/gi, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(jsonStr);

    const isPlaceholderTitle = (t) => {
      const norm = String(t || '').trim().toLowerCase();
      return !norm || [
        'nhiệm vụ mới',
        'nhiệm vụ quan trọng',
        'nhiệm vụ khẩn cấp',
        'ghi chú mới',
        'tên nhiệm vụ',
        'hoạt động mới',
        'sự kiện mới',
        'tên hoạt động',
        'lịch mới'
      ].includes(norm);
    };

    if (parsed && parsed.type === 'CREATE_EVENT' && parsed.data && !isPlaceholderTitle(parsed.data.title) && parsed.data.start_at && parsed.data.end_at) {
      action = {
        type: 'CREATE_EVENT',
        data: {
          title: String(parsed.data.title).trim(),
          start_at: String(parsed.data.start_at).trim(),
          end_at: String(parsed.data.end_at).trim(),
          location: parsed.data.location ? String(parsed.data.location).trim() : '',
          description: parsed.data.description ? String(parsed.data.description).trim() : '',
          priority: ['LOW', 'MEDIUM', 'HIGH'].includes(parsed.data.priority) ? parsed.data.priority : 'MEDIUM'
        }
      };
    } else if (parsed && parsed.type === 'CREATE_TASK' && parsed.data && !isPlaceholderTitle(parsed.data.title)) {
      action = {
        type: 'CREATE_TASK',
        data: {
          title: String(parsed.data.title).trim(),
          due_at: parsed.data.due_at ? String(parsed.data.due_at).trim() : null,
          description: parsed.data.description ? String(parsed.data.description).trim() : '',
          priority: ['LOW', 'MEDIUM', 'HIGH'].includes(parsed.data.priority) ? parsed.data.priority : 'MEDIUM'
        }
      };
    }
  } catch (err) {
    console.warn('[AI Action Parse Warning]', err.message);
  }

  return {
    cleanText: cleanText || (action ? 'Mình đã chuẩn bị thông tin bên dưới, bạn bấm xác nhận để lưu nhé:' : rawText.trim()),
    action
  };
}

/**
 * Helper gọi Google Gemini API qua SDK @google/genai
 * Hỗ trợ tự động Retry (tối đa 3 lần, mỗi lần cách nhau 2 giây) và fallback model khi gặp 503/429
 */
async function callGemini(contents, systemInstruction = '') {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { ok: false, error: 'NO_API_KEY' };
  }

  const ai = new GoogleGenAI({ apiKey });
  const config = {
    temperature: 0.4,
    maxOutputTokens: 1024
  };

  if (systemInstruction) {
    config.systemInstruction = systemInstruction;
  }

  let lastError = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const modelName = GEMINI_MODELS[(attempt - 1) % GEMINI_MODELS.length];
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents,
        config
      });

      const text = response && response.text;
      if (!text) {
        return { ok: false, error: 'EMPTY_RESPONSE' };
      }

      return { ok: true, text: text.trim(), model: modelName };
    } catch (error) {
      const status = error.status || error.code;
      lastError = error;
      console.error(`[Gemini API Error] Attempt ${attempt}/${MAX_RETRIES} (${modelName}):`, status || '', error.message);

      const isTransient = status === 503 || status === 429;
      if (isTransient && attempt < MAX_RETRIES) {
        console.warn(`[Gemini Retry] Gặp lỗi ${status}, đợi ${RETRY_DELAY_MS}ms trước khi thử lại...`);
        await sleep(RETRY_DELAY_MS);
        continue;
      }

      // Nếu là lỗi 404 (model không khả dụng) thì thử ngay model kế tiếp
      if (status === 404 && attempt < MAX_RETRIES) {
        continue;
      }

      break;
    }
  }

  const finalStatus = lastError && (lastError.status || lastError.code);
  if (finalStatus === 503 || finalStatus === 429) {
    return {
      ok: false,
      error: 'OVERLOADED',
      status: 503,
      message: OVERLOADED_MESSAGE
    };
  }

  return {
    ok: false,
    error: finalStatus ? 'API_ERROR' : 'NETWORK_ERROR',
    status: finalStatus,
    message: lastError ? lastError.message : 'Unknown error'
  };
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

    const { formatted: vnNow, weekday: vnWeekday } = getVietnamNowInfo();

    const systemPrompt = `Bạn là bộ máy phân tích ngôn ngữ tự nhiên chuyên trích xuất thông tin lịch trình cho ứng dụng TimeFlow.
Thời gian hiện tại (Việt Nam GMT+7): ${vnNow} (${vnWeekday}).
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
3. Quy tắc tính giờ: Tính chính xác theo giờ hiện tại Việt Nam ở trên (kể cả mốc tương đối như "5 phút tới", "sáng mai 9h"). Nếu người dùng không chỉ định thời lượng kết thúc, mặc định sự kiện kéo dài 60 phút từ start_at.
4. Ưu tiên: Nếu có từ 'khẩn cấp', 'gấp', 'quan trọng' -> HIGH; bình thường -> MEDIUM.`;

    const result = await callGemini([{ role: 'user', parts: [{ text: text.trim() }] }], systemPrompt);

    if (!result.ok) {
      if (result.error === 'OVERLOADED' || result.status === 503 || result.status === 429) {
        return res.status(503).json({
          success: false,
          message: OVERLOADED_MESSAGE
        });
      }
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

    // 3. Lấy tối đa 6 tin nhắn GẦN NHẤT làm ngữ cảnh (đúng thứ tự thời gian)
    const [historyRows] = await db.promise().query(
      `SELECT role, content FROM (
         SELECT message_id, role, content FROM ai_messages
         WHERE conversation_id = ?
         ORDER BY message_id DESC LIMIT 6
       ) recent ORDER BY message_id ASC`,
      [conversation_id]
    );

    // 4. Lấy thống kê tổng quan, sự kiện sắp tới và nhiệm vụ của user để AI có đầy đủ ngữ cảnh
    const [[eventStats]] = await db.promise().query(
      `SELECT
         COUNT(*) AS total_events,
         SUM(CASE WHEN status != 'CANCELLED' THEN 1 ELSE 0 END) AS active_events,
         SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_events
       FROM events WHERE user_id = ?`,
      [userId]
    );

    const [[taskStats]] = await db.promise().query(
      `SELECT
         COUNT(*) AS total_tasks,
         SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_tasks,
         SUM(CASE WHEN status != 'COMPLETED' THEN 1 ELSE 0 END) AS pending_tasks
       FROM tasks WHERE user_id = ?`,
      [userId]
    );

    const [upcomingEvents] = await db.promise().query(
      `SELECT title,
              DATE_FORMAT(start_at, '%Y-%m-%d %H:%i') AS start_at,
              DATE_FORMAT(end_at, '%Y-%m-%d %H:%i') AS end_at,
              location
       FROM events
       WHERE user_id = ? AND status != 'CANCELLED' AND end_at >= NOW()
       ORDER BY start_at ASC LIMIT 5`,
      [userId]
    );

    const [pendingTaskRows] = await db.promise().query(
      `SELECT title,
              DATE_FORMAT(due_at, '%Y-%m-%d %H:%i') AS due_at,
              priority
       FROM tasks
       WHERE user_id = ? AND status != 'COMPLETED'
       ORDER BY due_at IS NULL, due_at ASC LIMIT 5`,
      [userId]
    );

    const activeEventsCount = Number(eventStats?.active_events || 0);
    const completedTasksCount = Number(taskStats?.completed_tasks || 0);
    const pendingTasksCount = Number(taskStats?.pending_tasks || 0);
    const totalTasksCount = Number(taskStats?.total_tasks || 0);

    const statsContextText = `- Tổng số sự kiện trên lịch: ${activeEventsCount} sự kiện
- Nhiệm vụ / ghi chú đã hoàn thành: ${completedTasksCount}
- Nhiệm vụ / ghi chú đang làm / chưa hoàn thành: ${pendingTasksCount} (Tổng nhiệm vụ: ${totalTasksCount})`;

    const eventContextText = upcomingEvents.length > 0
      ? upcomingEvents.map(e => `- ${e.title}: ${e.start_at} -> ${e.end_at}${e.location ? ` (${e.location})` : ''}`).join('\n')
      : 'Không có sự kiện sắp tới.';

    const taskContextText = pendingTaskRows.length > 0
      ? pendingTaskRows.map(t => `- ${t.title}${t.due_at ? ` (Hạn: ${t.due_at})` : ''} [Ưu tiên: ${t.priority}]`).join('\n')
      : 'Không có nhiệm vụ nào đang chờ.';

    const { formatted: vnNow, weekday: vnWeekday, defaultStart, defaultEnd, defaultUrgentDue } = getVietnamNowInfo();

    const systemInstruction = `Bạn là Trợ lý AI TimeFlow thực thi lệnh đặt lịch, tạo nhiệm vụ và báo cáo thống kê cá nhân.
Thời gian hiện tại (Việt Nam GMT+7): ${vnNow} (${vnWeekday}).

THỐNG KÊ HIỆN TẠI CỦA NGƯỜI DÙNG (DỮ LIỆU THẬT TỪ HỆ THỐNG):
${statsContextText}

LỊCH TRÌNH SẮP TỚI:
${eventContextText}

NHIỆM VỤ ĐANG LÀM / CHƯA HOÀN THÀNH:
${taskContextText}

QUY TẮC TUYỆT ĐỐI (KHÔNG ĐƯỢC VI PHẠM):
1. CẤM hỏi lại các câu hỏi dư thừa (như mục tiêu, phương pháp, lý do, trình độ...).
2. CẤM đưa lời khuyên, mẹo học tập hay động viên trừ khi người dùng chủ động hỏi xin tư vấn.
3. CẤM TUYỆT ĐỐI tự bịa tên chung chung (như "Nhiệm vụ quan trọng", "Nhiệm vụ mới", "Hoạt động mới", "Sự kiện mới") khi người dùng chưa nói tên công việc/hoạt động cụ thể!
   - Nếu người dùng muốn tạo nhiệm vụ nhưng CHƯA nói tên công việc cụ thể (VD: "tôi muốn thêm 1 nhiệm vụ vào phần khẩn cấp quan trọng"): KHÔNG xuất thẻ <ACTION>, chỉ hỏi lại đúng 1 câu ngắn: "Bạn muốn đặt tên nhiệm vụ là gì và hạn chót (deadline) khi nào?"
   - Nếu người dùng muốn tạo lịch nhưng CHƯA nói tên hoạt động cụ thể (VD: "tạo lịch giúp tôi"): KHÔNG xuất thẻ <ACTION>, chỉ hỏi lại đúng 1 câu ngắn: "Bạn muốn tạo lịch cho hoạt động gì và lúc mấy giờ?"
4. Khi người dùng hỏi về thống kê, tổng quan, tiến độ, số sự kiện hoặc nhiệm vụ: trả lời ngắn gọn, chính xác dựa trên mục "THỐNG KÊ HIỆN TẠI CỦA NGƯỜI DÙNG" ở trên.
5. Khi người dùng yêu cầu tạo lịch / lên lịch / đặt lịch VÀ ĐÃ CÓ tên hoạt động cụ thể (VD: "tạo lịch học tiếng anh"):
   - LẬP TỨC tạo đề xuất ngay, KHÔNG hỏi thêm!
   - Nếu người dùng có nêu thời gian (VD: "5 phút tới", "9h sáng mai", "20h tối nay"), tính chính xác start_at từ ${vnNow} và end_at = start_at + 60 phút (trừ khi nêu rõ giờ kết thúc).
   - Nếu người dùng KHÔNG nêu thời gian, dùng ngay khung giờ mặc định: start_at = "${defaultStart}", end_at = "${defaultEnd}".
   - Chỉ trả lời ĐÚNG 1 câu ngắn gọn dùng từ "sự kiện trên lịch" (VD: "Mình đã chuẩn bị sự kiện trên lịch bên dưới, bạn bấm xác nhận hoặc nhắn lại nếu muốn đổi giờ nhé:") rồi gắn NGAY thẻ <ACTION> ở cuối:
   <ACTION>{"type":"CREATE_EVENT","data":{"title":"Tên hoạt động","start_at":"YYYY-MM-DD HH:mm:ss","end_at":"YYYY-MM-DD HH:mm:ss","location":"","description":"","priority":"MEDIUM"}}</ACTION>
6. Khi người dùng yêu cầu tạo nhiệm vụ / ghi chú / việc cần làm (hoặc nhắc đến Ma trận ưu tiên: khẩn cấp, quan trọng, làm ngay, lên lịch, ủy quyền, loại bỏ, deadline) VÀ ĐÃ CÓ tên nhiệm vụ cụ thể:
   - Quy tắc Ma trận Eisenhower 2 trục của TimeFlow:
     + Trục Quan trọng (priority): HIGH / MEDIUM = Quan trọng; LOW = Không quan trọng.
     + Trục Khẩn cấp (due_at): Có hạn chót và còn <= 7 ngày = Khẩn cấp; > 7 ngày hoặc null = Không khẩn cấp.
     + Do đó:
       * "Làm ngay" / "Khẩn cấp & Quan trọng": priority = "HIGH", nếu user không nêu deadline thì đặt due_at = "${defaultUrgentDue}".
       * "Lên lịch" / "Quan trọng & Không khẩn cấp": priority = "MEDIUM", nếu user không nêu deadline thì đặt due_at = null.
       * "Uỷ quyền" / "Không quan trọng & Khẩn cấp": priority = "LOW", nếu user không nêu deadline thì đặt due_at = "${defaultUrgentDue}".
       * "Loại bỏ" / "Không quan trọng & Không khẩn cấp": priority = "LOW", nếu user không nêu deadline thì đặt due_at = null.
   - LẬP TỨC tạo đề xuất CREATE_TASK ngay, KHÔNG hỏi thêm!
   - Chỉ trả lời ĐÚNG 1 câu ngắn gọn dùng từ "nhiệm vụ" — TUYỆT ĐỐI KHÔNG dùng từ "lịch" (VD: "Mình đã chuẩn bị nhiệm vụ bên dưới, bạn bấm xác nhận hoặc nhắn lại nếu muốn đổi hạn chót nhé:") rồi gắn NGAY thẻ <ACTION> ở cuối:
   <ACTION>{"type":"CREATE_TASK","data":{"title":"Tên nhiệm vụ","due_at":null,"description":"","priority":"MEDIUM"}}</ACTION>
   (Nếu user có nêu hạn chót cụ thể thì luôn ưu tiên điền "YYYY-MM-DD HH:mm:ss" theo đúng hạn chót đó).
7. GIỮ NGUYÊN LOẠI KHI CHỈNH SỬA: Nếu ở lượt trước bạn vừa đề xuất một NHIỆM VỤ (CREATE_TASK) và người dùng nhắn thêm giờ/ngày (VD: "6 giờ sáng", "20h tối mai") để sửa hạn chót, BẮT BUỘC giữ nguyên loại CREATE_TASK và cập nhật due_at — TUYỆT ĐỐI KHÔNG tự chuyển sang CREATE_EVENT! Ngược lại, nếu đang chỉnh sửa sự kiện trên lịch thì giữ nguyên CREATE_EVENT.`;

    const contents = historyRows.map(h => ({
      role: h.role === 'ASSISTANT' ? 'model' : 'user',
      parts: [{ text: h.content }]
    }));

    const result = await callGemini(contents, systemInstruction);

    if (!result.ok) {
      if (result.error === 'OVERLOADED' || result.status === 503 || result.status === 429) {
        return res.status(503).json({
          success: false,
          message: OVERLOADED_MESSAGE
        });
      }
      return res.status(502).json({
        success: false,
        message: 'Không thể kết nối đến máy chủ Google Gemini. Vui lòng kiểm tra lại kết nối mạng hoặc GEMINI_API_KEY.'
      });
    }

    const { cleanText: assistantReply, action: proposedAction } = extractProposedAction(result.text);

    // 5. Lưu tin nhắn của trợ lý vào cơ sở dữ liệu (chỉ lưu phần text sạch)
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
      message_id: assistantMsg.insertId,
      action: proposedAction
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
