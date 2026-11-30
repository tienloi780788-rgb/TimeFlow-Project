/**
 * js/ai.js
 * Quản lý Trợ lý AI:
 * 1. Bóc tách sự kiện từ ngôn ngữ tự nhiên (Natural Language Event Extraction)
 * 2. Cửa sổ Chatbot tương tác và hỏi đáp lịch trình
 */
const aiModule = {
  activeConversationId: null,

  init() {
    this.bindEvents();
    this.checkAiStatus();
  },

  async checkAiStatus() {
    try {
      const res = await api.getAiStatus();
      const aiStatusBanner = document.getElementById('aiStatusNotice');
      if (aiStatusBanner) {
        if (!res.available) {
          aiStatusBanner.textContent = '💡 ' + res.message;
          aiStatusBanner.classList.remove('hidden');
        } else {
          aiStatusBanner.classList.add('hidden');
        }
      }
    } catch {
      // Bỏ qua lỗi nếu backend chưa bật
    }
  },

  bindEvents() {
    // Nút mở modal AI tạo lịch
    const openAiModalBtn = document.getElementById('openAiCreateBtn');
    if (openAiModalBtn) {
      openAiModalBtn.addEventListener('click', () => this.openAiModal());
    }

    const closeAiModalBtn = document.getElementById('closeAiModal');
    if (closeAiModalBtn) {
      closeAiModalBtn.addEventListener('click', () => this.closeAiModal());
    }

    // Đóng khi click ngoài backdrop modal AI
    const aiModal = document.getElementById('aiModal');
    if (aiModal) {
      aiModal.addEventListener('click', (e) => {
        if (e.target === aiModal) this.closeAiModal();
      });
    }

    // Submit bóc tách AI
    const aiExtractBtn = document.getElementById('aiExtractSubmitBtn');
    if (aiExtractBtn) {
      aiExtractBtn.addEventListener('click', () => this.handleExtractEvent());
    }

    // Nút xác nhận tạo sự kiện sau khi xem trước (Preview & Confirm)
    const aiConfirmCreateBtn = document.getElementById('aiConfirmCreateBtn');
    if (aiConfirmCreateBtn) {
      aiConfirmCreateBtn.addEventListener('click', () => this.handleConfirmCreate());
    }

    // Cửa sổ Chatbot AI (nút mở/đóng widget)
    const toggleChatbotBtn = document.getElementById('toggleChatbotBtn');
    const chatbotWidget = document.getElementById('chatbotWidget');
    const closeChatbotBtn = document.getElementById('closeChatbotBtn');

    if (toggleChatbotBtn && chatbotWidget) {
      toggleChatbotBtn.addEventListener('click', () => {
        chatbotWidget.classList.toggle('active');
      });
    }

    if (closeChatbotBtn && chatbotWidget) {
      closeChatbotBtn.addEventListener('click', () => {
        chatbotWidget.classList.remove('active');
      });
    }

    const clearChatBtn = document.getElementById('clearChatBtn');
    if (clearChatBtn) {
      clearChatBtn.addEventListener('click', () => this.handleClearChat());
    }

    // Gửi tin nhắn Chatbot
    const chatForm = document.getElementById('chatbotForm');
    if (chatForm) {
      chatForm.addEventListener('submit', (e) => this.handleSendChatMessage(e));
    }
  },

  openAiModal() {
    const modal = document.getElementById('aiModal');
    if (!modal) return;
    modal.classList.add('active');

    // Reset lại vùng kết quả xem trước
    const previewEl = document.getElementById('aiPreviewBox');
    if (previewEl) previewEl.classList.add('hidden');
    const input = document.getElementById('aiPromptInput');
    if (input) input.value = '';
  },

  closeAiModal() {
    const modal = document.getElementById('aiModal');
    if (modal) modal.classList.remove('active');
  },

  async handleExtractEvent() {
    const input = document.getElementById('aiPromptInput');
    const text = input?.value.trim();
    const btn = document.getElementById('aiExtractSubmitBtn');

    if (!text) {
      if (window.showToast) window.showToast('Vui lòng nhập nội dung sự kiện!', 'error');
      return;
    }

    try {
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Đang phân tích AI... ⏳';
      }

      const res = await api.extractEvent(text);
      const ev = res.data;

      // Hiển thị hộp xem trước (Preview)
      const previewBox = document.getElementById('aiPreviewBox');
      if (previewBox) {
        previewBox.classList.remove('hidden');
        document.getElementById('prevAiTitle').textContent = ev.title || '(Không có tiêu đề)';
        document.getElementById('prevAiTime').textContent = `${ev.start_at} ➔ ${ev.end_at}`;
        document.getElementById('prevAiLoc').textContent = ev.location || 'Chưa xác định';
        document.getElementById('prevAiPriority').textContent = ev.priority || 'MEDIUM';
        document.getElementById('prevAiDesc').textContent = ev.description || '(Không có mô tả)';

        // Lưu tạm data vào element để xác nhận tạo
        previewBox.dataset.event = JSON.stringify(ev);
      }

      if (window.showToast) window.showToast('Trích xuất thành công! Hãy kiểm tra và bấm "Tạo sự kiện".', 'success');
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Phân tích & Xem trước 🚀';
      }
    }
  },

  async handleConfirmCreate() {
    const previewBox = document.getElementById('aiPreviewBox');
    const raw = previewBox?.dataset.event;
    if (!raw) return;

    try {
      const ev = JSON.parse(raw);
      const res = await api.createEvent({
        title: ev.title,
        description: ev.description,
        location: ev.location,
        start_at: ev.start_at,
        end_at: ev.end_at,
        priority: ev.priority || 'MEDIUM',
        status: 'SCHEDULED'
      });

      if (res.warning && window.showToast) {
        window.showToast(res.warning, 'warning');
      } else if (window.showToast) {
        window.showToast('Đã thêm sự kiện vào lịch thành công!', 'success');
      }

      this.closeAiModal();
      // Load lại lịch
      if (window.calendarModule) {
        await window.calendarModule.loadEvents();
      }
    } catch (err) {
      if (window.showToast) window.showToast(`Lỗi tạo sự kiện: ${err.message}`, 'error');
    }
  },

  async handleSendChatMessage(e) {
    e.preventDefault();
    const input = document.getElementById('chatbotInput');
    const msg = input?.value.trim();
    if (!msg) return;

    input.value = '';
    this.appendMessage('USER', msg);

    // Indicator đang gõ
    const typingId = this.appendTypingIndicator();

    try {
      const res = await api.sendAiChat(msg, this.activeConversationId);
      this.activeConversationId = res.conversation_id;

      this.removeTypingIndicator(typingId);
      this.appendMessage('ASSISTANT', res.reply);
    } catch (err) {
      this.removeTypingIndicator(typingId);
      this.appendMessage('ASSISTANT', `⚠️ Lỗi: ${err.message}`);
    }
  },

  appendMessage(role, text) {
    const chatBody = document.getElementById('chatbotMessages');
    if (!chatBody) return;

    const msgEl = document.createElement('div');
    msgEl.className = `chat-bubble ${role === 'USER' ? 'user-msg' : 'ai-msg'}`;
    msgEl.textContent = text;

    chatBody.appendChild(msgEl);
    chatBody.scrollTop = chatBody.scrollHeight;
  },

  appendTypingIndicator() {
    const chatBody = document.getElementById('chatbotMessages');
    if (!chatBody) return null;

    const id = 'typing_' + Date.now();
    const el = document.createElement('div');
    el.id = id;
    el.className = 'chat-bubble ai-msg typing';
    el.textContent = 'Trợ lý đang suy nghĩ... 💭';

    chatBody.appendChild(el);
    chatBody.scrollTop = chatBody.scrollHeight;
    return id;
  },

  removeTypingIndicator(id) {
    if (!id) return;
    const el = document.getElementById(id);
    if (el) el.remove();
  },

  async handleClearChat() {
    if (this.activeConversationId && api.getToken()) {
      try {
        await api.deleteAiConversation(this.activeConversationId);
      } catch (err) {
        console.warn('Không xóa được hội thoại cũ:', err.message);
      }
    }
    this.activeConversationId = null;
    const chatBody = document.getElementById('chatbotMessages');
    if (chatBody) {
      chatBody.innerHTML = `
        <div class="chat-bubble ai-msg">
          Xin chào! Tôi là trợ lý ảo TimeFlow. Bạn có thể hỏi tôi về lịch trình sắp tới hoặc nhờ tôi tư vấn phân bổ thời gian học tập &amp; làm việc nhé!
        </div>
      `;
    }
    if (window.showToast) window.showToast('Đã tạo cuộc trò chuyện mới.', 'info');
  }
};

window.aiModule = aiModule;
