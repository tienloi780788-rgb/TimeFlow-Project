/**
 * js/notifications.js
 * Quản lý chuông thông báo và danh sách thông báo
 */
const notificationsModule = {
  notifications: [],
  _pollTimer: null,
  _seenIds: new Set(),
  _initialized: false,

  async init() {
    this.bindEvents();
    if (api.getToken()) {
      await this.loadNotifications();
      this.startPolling();
    }

    window.addEventListener('auth:loginSuccess', async () => {
      this._seenIds.clear();
      this._initialized = false;
      await this.loadNotifications();
      this.startPolling();
    });

    window.addEventListener('auth:logout', () => {
      this.stopPolling();
      this.notifications = [];
      this._seenIds.clear();
      this._initialized = false;
      this.render();
    });
  },

  startPolling() {
    this.stopPolling();
    this._pollTimer = setInterval(() => {
      if (api.getToken()) this.loadNotifications(true);
    }, 30000);
  },

  stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  },

  bindEvents() {
    const notifBtn = document.getElementById('notifBtn');
    const notifDropdown = document.getElementById('notifDropdown');
    const markAllReadBtn = document.getElementById('markAllReadBtn');

    if (notifBtn && notifDropdown) {
      notifBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        notifDropdown.classList.toggle('active');
      });

      document.addEventListener('click', (e) => {
        if (!notifDropdown.contains(e.target) && e.target !== notifBtn) {
          notifDropdown.classList.remove('active');
        }
      });
    }

    if (markAllReadBtn) {
      markAllReadBtn.addEventListener('click', async () => {
        try {
          await api.markAllNotificationsRead();
          await this.loadNotifications();
          if (window.showToast) window.showToast('Đã đánh dấu tất cả là đã đọc.', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      });
    }
  },

  async loadNotifications(showPopupForNew = false) {
    try {
      const res = await api.getNotifications();
      const list = res.data || [];

      if (showPopupForNew && this._initialized && window.showToast) {
        const freshUnread = list.filter(n => !n.is_read && !this._seenIds.has(n.notification_id));
        if (freshUnread.length > 0) {
          const latest = freshUnread[0];
          window.showToast(`${latest.title}${latest.message ? ' — ' + latest.message : ''}`, 'info');
        }
      }

      list.forEach(n => this._seenIds.add(n.notification_id));
      this._initialized = true;
      this.notifications = list;
      this.render();
    } catch (err) {
      console.warn('Lỗi tải thông báo:', err.message);
    }
  },

  render() {
    const listEl = document.getElementById('notifList');
    const badgeEl = document.getElementById('notifBadge');
    if (!listEl) return;

    listEl.innerHTML = '';

    const unreadCount = this.notifications.filter(n => !n.is_read).length;
    if (badgeEl) {
      if (unreadCount > 0) {
        badgeEl.textContent = unreadCount > 99 ? '99+' : unreadCount;
        badgeEl.classList.remove('hidden');
      } else {
        badgeEl.classList.add('hidden');
      }
    }

    if (this.notifications.length === 0) {
      listEl.innerHTML = '<div class="notif-empty">Không có thông báo nào.</div>';
      return;
    }

    this.notifications.forEach(n => {
      const item = document.createElement('div');
      item.className = `notif-item ${n.is_read ? '' : 'unread'}`;
      item.innerHTML = `
        <button type="button" class="notif-delete-btn" title="Xóa thông báo">✕</button>
        <div class="notif-title">${this.escapeHtml(n.title)}</div>
        <div class="notif-msg">${this.escapeHtml(n.message || '')}</div>
        <div class="notif-time">${n.created_at ? n.created_at.slice(0, 16) : ''}</div>
      `;

      item.querySelector('.notif-delete-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await api.deleteNotification(n.notification_id);
          await this.loadNotifications();
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      });

      if (!n.is_read) {
        item.addEventListener('click', async () => {
          try {
            await api.markNotificationRead(n.notification_id);
            await this.loadNotifications();
          } catch {}
        });
      }

      listEl.appendChild(item);
    });
  },

  escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  }
};

window.notificationsModule = notificationsModule;
