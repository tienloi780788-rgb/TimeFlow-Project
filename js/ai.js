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

    if (api.getToken()) {
      this.loadLatestConversation();
    }

    window.addEventListener('auth:loginSuccess', () => {
      this.checkAiStatus();
      this.loadLatestConversation();
    });

    window.addEventListener('auth:logout', () => {
      this.activeConversationId = null;
      this.resetChatMessagesUI();
      this.closeHistoryPanel();
    });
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

    const newChatBtn = document.getElementById('newChatBtn');
    if (newChatBtn) {
      newChatBtn.addEventListener('click', () => this.startNewConversation());
    }

    const chatHistoryBtn = document.getElementById('chatHistoryBtn');
    if (chatHistoryBtn) {
      chatHistoryBtn.addEventListener('click', () => this.toggleHistoryPanel());
    }

    const closeChatHistoryBtn = document.getElementById('closeChatHistoryBtn');
    if (closeChatHistoryBtn) {
      closeChatHistoryBtn.addEventListener('click', () => this.closeHistoryPanel());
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
      this.appendMessage('ASSISTANT', res.reply, res.action || null);
    } catch (err) {
      this.removeTypingIndicator(typingId);
      if (err.status === 503) {
        const msgText = err.message || '⚠️ Trợ lý AI hiện đang quá tải, vui lòng thử lại sau ít phút.';
        this.appendMessage('ASSISTANT', msgText);
      } else {
        const msgText = err.message && err.message.startsWith('⚠️') ? err.message : `⚠️ Lỗi: ${err.message}`;
        this.appendMessage('ASSISTANT', msgText);
      }
    }
  },

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  formatMessageHtml(text) {
    let safe = this.escapeHtml(text || '');
    // In đậm **text**
    safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    // Gạch đầu dòng "- " hoặc "* " ở đầu dòng
    safe = safe.replace(/^[\-\*]\s+/gm, '• ');
    // In nghiêng *text*
    safe = safe.replace(/\*([^\*\n]+?)\*/g, '<em>$1</em>');
    // Xuống dòng
    safe = safe.replace(/\n/g, '<br>');
    return safe;
  },

  formatPriorityLabel(priority) {
    if (priority === 'HIGH') return 'Cao';
    if (priority === 'LOW') return 'Thấp';
    return 'Trung bình';
  },

  appendMessage(role, text, action = null) {
    const chatBody = document.getElementById('chatbotMessages');
    if (!chatBody) return;

    const msgEl = document.createElement('div');
    msgEl.className = `chat-bubble ${role === 'USER' ? 'user-msg' : 'ai-msg'}`;

    if (role === 'USER') {
      msgEl.textContent = text;
    } else {
      const textWrap = document.createElement('div');
      textWrap.className = 'chat-msg-text';
      textWrap.innerHTML = this.formatMessageHtml(text);
      msgEl.appendChild(textWrap);

      if (action && (action.type === 'CREATE_EVENT' || action.type === 'CREATE_TASK')) {
        msgEl.appendChild(this.buildActionCard(action));
      }
    }

    chatBody.appendChild(msgEl);
    chatBody.scrollTop = chatBody.scrollHeight;
  },

  buildActionCard(action) {
    const card = document.createElement('div');
    card.className = 'chat-action-card';
    const d = action.data || {};
    const isEvent = action.type === 'CREATE_EVENT';

    let detailsHtml = '';
    if (isEvent) {
      detailsHtml = `
        <div class="chat-action-header">📅 Đề xuất sự kiện trên lịch</div>
        <div class="chat-action-row"><b>Tên:</b> ${this.escapeHtml(d.title)}</div>
        <div class="chat-action-row"><b>Bắt đầu:</b> ${this.escapeHtml(d.start_at)}</div>
        <div class="chat-action-row"><b>Kết thúc:</b> ${this.escapeHtml(d.end_at)}</div>
        ${d.location ? `<div class="chat-action-row"><b>Địa điểm:</b> ${this.escapeHtml(d.location)}</div>` : ''}
        <div class="chat-action-row"><b>Ưu tiên:</b> ${this.formatPriorityLabel(d.priority)}</div>
        ${d.description ? `<div class="chat-action-row"><b>Ghi chú:</b> ${this.escapeHtml(d.description)}</div>` : ''}
      `;
    } else {
      detailsHtml = `
        <div class="chat-action-header">📝 Đề xuất nhiệm vụ / ghi chú</div>
        <div class="chat-action-row"><b>Tên:</b> ${this.escapeHtml(d.title)}</div>
        ${d.due_at ? `<div class="chat-action-row"><b>Hạn chót:</b> ${this.escapeHtml(d.due_at)}</div>` : ''}
        <div class="chat-action-row"><b>Ưu tiên:</b> ${this.formatPriorityLabel(d.priority)}</div>
        ${d.description ? `<div class="chat-action-row"><b>Mô tả:</b> ${this.escapeHtml(d.description)}</div>` : ''}
      `;
    }

    card.innerHTML = detailsHtml;

    const btnRow = document.createElement('div');
    btnRow.className = 'chat-action-btns';

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'chat-btn-confirm';
    confirmBtn.textContent = isEvent ? '✓ Xác nhận tạo lịch' : '✓ Xác nhận lưu nhiệm vụ';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'chat-btn-cancel';
    cancelBtn.textContent = 'Hủy';

    confirmBtn.addEventListener('click', async () => {
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;
      confirmBtn.textContent = 'Đang lưu...';

      try {
        if (isEvent) {
          const res = await api.createEvent({
            title: d.title,
            description: d.description || '',
            location: d.location || '',
            start_at: d.start_at,
            end_at: d.end_at,
            priority: d.priority || 'MEDIUM',
            status: 'SCHEDULED'
          });

          if (window.calendarModule && window.calendarModule.loadEvents) {
            await window.calendarModule.loadEvents();
          }

          if (res.warning && window.showToast) {
            window.showToast(res.warning, 'warning');
          } else if (window.showToast) {
            window.showToast('Đã thêm sự kiện vào lịch thành công!', 'success');
          }

          btnRow.innerHTML = `<span class="chat-action-status done">✅ Đã thêm vào lịch${res.warning ? ' (có trùng giờ)' : ''}</span>`;
        } else {
          await api.createTask({
            title: d.title,
            description: d.description || '',
            due_at: d.due_at || null,
            priority: d.priority || 'MEDIUM',
            status: 'PENDING'
          });

          if (window.tasksModule && window.tasksModule.loadTasks) {
            await window.tasksModule.loadTasks();
          }

          if (window.showToast) {
            window.showToast('Đã lưu nhiệm vụ mới thành công!', 'success');
          }

          btnRow.innerHTML = '<span class="chat-action-status done">✅ Đã lưu vào Nhiệm vụ / Ghi chú</span>';
        }
      } catch (err) {
        confirmBtn.disabled = false;
        cancelBtn.disabled = false;
        confirmBtn.textContent = isEvent ? '✓ Xác nhận tạo lịch' : '✓ Xác nhận lưu nhiệm vụ';
        if (window.showToast) window.showToast(`Lỗi lưu: ${err.message}`, 'error');
      }
    });

    cancelBtn.addEventListener('click', () => {
      btnRow.innerHTML = '<span class="chat-action-status cancelled">Đã hủy</span>';
    });

    btnRow.appendChild(confirmBtn);
    btnRow.appendChild(cancelBtn);
    card.appendChild(btnRow);
    return card;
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

  resetChatMessagesUI() {
    const chatBody = document.getElementById('chatbotMessages');
    if (chatBody) {
      chatBody.innerHTML = `
        <div class="chat-bubble ai-msg">
          Xin chào! Tôi là trợ lý ảo TimeFlow. Bạn có thể hỏi tôi về lịch trình sắp tới hoặc nhờ tôi tư vấn phân bổ thời gian học tập &amp; làm việc nhé!
        </div>
      `;
    }
  },

  async loadLatestConversation() {
    if (!api.getToken()) return;
    try {
      const res = await api.getAiConversations();
      const list = res?.data || [];
      if (list.length > 0) {
        await this.openConversation(list[0].conversation_id, false);
      } else {
        this.activeConversationId = null;
        this.resetChatMessagesUI();
      }
    } catch (err) {
      console.warn('[AI] Không tải được lịch sử hội thoại:', err.message);
    }
  },

  async openConversation(conversationId, closePanel = true) {
    if (!api.getToken() || !conversationId) return;
    try {
      const res = await api.getAiMessages(conversationId);
      const messages = res?.data || [];
      this.activeConversationId = Number(conversationId);

      const chatBody = document.getElementById('chatbotMessages');
      if (chatBody) {
        chatBody.innerHTML = '';
        if (messages.length === 0) {
          this.resetChatMessagesUI();
        } else {
          messages.forEach(m => {
            this.appendMessage(m.role === 'USER' ? 'USER' : 'ASSISTANT', m.content);
          });
        }
      }

      if (closePanel) {
        this.closeHistoryPanel();
      }
    } catch (err) {
      if (window.showToast) window.showToast(`Không mở được hội thoại: ${err.message}`, 'error');
    }
  },

  startNewConversation() {
    this.activeConversationId = null;
    this.resetChatMessagesUI();
    this.closeHistoryPanel();
    const input = document.getElementById('chatbotInput');
    if (input) input.focus();
  },

  toggleHistoryPanel() {
    const panel = document.getElementById('chatHistoryPanel');
    if (!panel) return;
    const willOpen = panel.classList.contains('hidden');
    if (willOpen) {
      panel.classList.remove('hidden');
      this.renderHistoryList();
    } else {
      panel.classList.add('hidden');
    }
  },

  closeHistoryPanel() {
    const panel = document.getElementById('chatHistoryPanel');
    if (panel) panel.classList.add('hidden');
  },

  async renderHistoryList() {
    const listEl = document.getElementById('chatHistoryList');
    if (!listEl) return;

    if (!api.getToken()) {
      listEl.innerHTML = '<div class="chat-history-empty">Vui lòng đăng nhập để xem lịch sử.</div>';
      return;
    }

    listEl.innerHTML = '<div class="chat-history-empty">Đang tải lịch sử...</div>';
    try {
      const res = await api.getAiConversations();
      const convs = res?.data || [];

      if (convs.length === 0) {
        listEl.innerHTML = '<div class="chat-history-empty">Chưa có cuộc trò chuyện nào được lưu.</div>';
        return;
      }

      const fmtDate = (dt) => {
        if (!dt) return '';
        const d = new Date(dt);
        if (isNaN(d.getTime())) return String(dt).slice(0, 16);
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      };

      listEl.innerHTML = '';
      convs.forEach(c => {
        const item = document.createElement('div');
        const isActive = Number(c.conversation_id) === Number(this.activeConversationId);
        item.className = `chat-history-item ${isActive ? 'active' : ''}`;
        item.innerHTML = `
          <div class="chat-history-info">
            <div class="chat-history-title">${this.escapeHtml(c.title || 'Cuộc trò chuyện')}</div>
            <div class="chat-history-date">${fmtDate(c.updated_at || c.created_at)}</div>
          </div>
          <button type="button" class="chat-history-del" title="Xóa cuộc trò chuyện này">🗑️</button>
        `;

        item.addEventListener('click', () => {
          this.openConversation(c.conversation_id, true);
        });

        item.querySelector('.chat-history-del').addEventListener('click', async (e) => {
          e.stopPropagation();
          try {
            await api.deleteAiConversation(c.conversation_id);
            if (Number(c.conversation_id) === Number(this.activeConversationId)) {
              this.activeConversationId = null;
              this.resetChatMessagesUI();
            }
            await this.renderHistoryList();
          } catch (err) {
            if (window.showToast) window.showToast(`Lỗi xóa lịch sử: ${err.message}`, 'error');
          }
        });

        listEl.appendChild(item);
      });
    } catch (err) {
      listEl.innerHTML = `<div class="chat-history-empty">Lỗi tải lịch sử: ${this.escapeHtml(err.message)}</div>`;
    }
  }
};

window.aiModule = aiModule;
