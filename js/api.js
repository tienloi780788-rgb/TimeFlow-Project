/**
 * js/api.js
 * Quản lý gọi API Backend và token JWT
 */
const API_BASE = 'http://localhost:3000/api';

const api = {
  getToken() {
    return localStorage.getItem('timeflow_token');
  },

  setToken(token) {
    if (token) {
      localStorage.setItem('timeflow_token', token);
    } else {
      localStorage.removeItem('timeflow_token');
    }
  },

  getCurrentUser() {
    const raw = localStorage.getItem('timeflow_user');
    try {
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  setCurrentUser(user) {
    if (user) {
      localStorage.setItem('timeflow_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('timeflow_user');
    }
  },

  async request(endpoint, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };

    const token = this.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers
      });

      // Xử lý tải file (như file .ics)
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/calendar')) {
        return await res.text();
      }

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 401 && !endpoint.includes('/auth/login')) {
          // Token hết hạn hoặc không hợp lệ -> thông báo đăng nhập lại
          this.setToken(null);
          this.setCurrentUser(null);
          window.dispatchEvent(new CustomEvent('auth:expired'));
        }
        const apiErr = new Error(data.message || `Lỗi yêu cầu: ${res.status}`);
        apiErr.status = res.status;
        throw apiErr;
      }

      return data;
    } catch (err) {
      console.error(`API Error [${endpoint}]:`, err.message);
      throw err;
    }
  },

  // Auth
  register(data) {
    return this.request('/auth/register', { method: 'POST', body: JSON.stringify(data) });
  },
  login(data) {
    return this.request('/auth/login', { method: 'POST', body: JSON.stringify(data) });
  },
  getProfile() {
    return this.request('/auth/profile');
  },
  updateProfile(data) {
    return this.request('/auth/profile', { method: 'PUT', body: JSON.stringify(data) });
  },
  uploadAvatar(image) {
    return this.request('/auth/avatar', { method: 'POST', body: JSON.stringify({ image }) });
  },
  changePassword(data) {
    return this.request('/auth/change-password', { method: 'PUT', body: JSON.stringify(data) });
  },

  // Categories
  getCategories(type) {
    const q = type ? `?type=${type}` : '';
    return this.request(`/categories${q}`);
  },
  createCategory(data) {
    return this.request('/categories', { method: 'POST', body: JSON.stringify(data) });
  },
  updateCategory(id, data) {
    return this.request(`/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },
  deleteCategory(id) {
    return this.request(`/categories/${id}`, { method: 'DELETE' });
  },

  // Events
  getEvents(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/events${query ? '?' + query : ''}`);
  },
  createEvent(data) {
    return this.request('/events', { method: 'POST', body: JSON.stringify(data) });
  },
  updateEvent(id, data) {
    return this.request(`/events/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },
  deleteEvent(id) {
    return this.request(`/events/${id}`, { method: 'DELETE' });
  },
  checkConflicts(start_at, end_at, exclude_id) {
    const params = new URLSearchParams({ start_at, end_at });
    if (exclude_id) params.append('exclude_id', exclude_id);
    return this.request(`/events/check-conflicts?${params.toString()}`);
  },
  getFreeSlots(date, duration = 60) {
    return this.request(`/events/free-slots?date=${date}&duration=${duration}`);
  },

  // Tasks
  getTasks(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/tasks${query ? '?' + query : ''}`);
  },
  createTask(data) {
    return this.request('/tasks', { method: 'POST', body: JSON.stringify(data) });
  },
  updateTask(id, data) {
    return this.request(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },
  updateTaskStatus(id, status) {
    return this.request(`/tasks/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
  },
  deleteTask(id) {
    return this.request(`/tasks/${id}`, { method: 'DELETE' });
  },

  // Reminders
  getReminders() {
    return this.request('/reminders');
  },
  createReminder(data) {
    return this.request('/reminders', { method: 'POST', body: JSON.stringify(data) });
  },
  deleteReminder(id) {
    return this.request(`/reminders/${id}`, { method: 'DELETE' });
  },

  // Notifications
  getNotifications(is_read) {
    const q = is_read !== undefined ? `?is_read=${is_read}` : '';
    return this.request(`/notifications${q}`);
  },
  markNotificationRead(id) {
    return this.request(`/notifications/${id}/read`, { method: 'PUT' });
  },
  markAllNotificationsRead() {
    return this.request('/notifications/read-all', { method: 'PUT' });
  },
  deleteNotification(id) {
    return this.request(`/notifications/${id}`, { method: 'DELETE' });
  },

  // AI
  getAiStatus() {
    return this.request('/ai/status');
  },
  extractEvent(text) {
    return this.request('/ai/extract-event', { method: 'POST', body: JSON.stringify({ text }) });
  },
  sendAiChat(message, conversation_id) {
    return this.request('/ai/chat', { method: 'POST', body: JSON.stringify({ message, conversation_id }) });
  },
  getAiConversations() {
    return this.request('/ai/conversations');
  },
  getAiMessages(conversation_id) {
    return this.request(`/ai/conversations/${conversation_id}/messages`);
  },
  deleteAiConversation(id) {
    return this.request(`/ai/conversations/${id}`, { method: 'DELETE' });
  },

  // Export
  exportIcs() {
    return this.request('/export/ics');
  },

  // Admin
  getAdminDashboard() {
    return this.request('/admin/dashboard');
  },
  getAdminUsers(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/admin/users${query ? '?' + query : ''}`);
  },
  updateUserStatus(id, status) {
    return this.request(`/admin/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
  },
  deleteUser(id) {
    return this.request(`/admin/users/${id}`, { method: 'DELETE' });
  }
};

window.api = api;
