/**
 * js/app.js
 * File điều phối SPA:
 * - Điều hướng View (Lịch, Deadline, Thống kê, Admin)
 * - Quản lý Theme (Dark/Light mode)
 * - Hệ thống Toast thông báo toàn cục
 * - Khởi chạy các module con
 */
const app = {
  activeView: 'week',

  init() {
    console.log('[TimeFlow] Đang khởi động hệ thống TimeFlow...');
    this.initTheme();
    this.initNavigation();
    this.initToast();

    // Khởi tạo các module con (hỗ trợ cả window object lẫn scope cục bộ)
    const authMod = window.auth || (typeof auth !== 'undefined' ? auth : null);
    const calMod = window.calendarModule || (typeof calendarModule !== 'undefined' ? calendarModule : null);
    const taskMod = window.tasksModule || (typeof tasksModule !== 'undefined' ? tasksModule : null);
    const aiMod = window.aiModule || (typeof aiModule !== 'undefined' ? aiModule : null);
    const adminMod = window.adminModule || (typeof adminModule !== 'undefined' ? adminModule : null);
    const notifMod = window.notificationsModule || (typeof notificationsModule !== 'undefined' ? notificationsModule : null);

    if (authMod) {
      try { authMod.init(); } catch (e) { console.error('[TimeFlow] Lỗi auth.init():', e); }
    } else {
      console.warn('[TimeFlow] Module auth không tìm thấy.');
    }

    if (calMod) {
      try { calMod.init(); } catch (e) { console.error('[TimeFlow] Lỗi calendarModule.init():', e); }
    } else {
      console.warn('[TimeFlow] Module calendarModule không tìm thấy.');
    }

    if (taskMod) {
      try { taskMod.init(); } catch (e) { console.error('[TimeFlow] Lỗi tasksModule.init():', e); }
    }

    if (aiMod) {
      try { aiMod.init(); } catch (e) { console.error('[TimeFlow] Lỗi aiModule.init():', e); }
    }

    if (adminMod) {
      try { adminMod.init(); } catch (e) { console.error('[TimeFlow] Lỗi adminModule.init():', e); }
    }

    if (notifMod) {
      try { notifMod.init(); } catch (e) { console.error('[TimeFlow] Lỗi notificationsModule.init():', e); }
    }

    console.log('[TimeFlow] Toàn bộ module đã khởi chạy thành công.');
  },

  initTheme() {
    const savedTheme = localStorage.getItem('timeflow_theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);

    const themeBtn = document.getElementById('themeBtn');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme');
        const next = current === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem('timeflow_theme', next);

        const txt = themeBtn.querySelector('.txt');
        if (txt) {
          txt.textContent = next === 'dark' ? 'Chế độ sáng' : 'Chế độ tối';
        }
      });
    }
  },

  initNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      item.addEventListener('click', () => {
        const view = item.getAttribute('data-view');
        if (!view) return;

        // Nếu bấm tab Admin nhưng không phải admin thì chặn
        if (view === 'admin') {
          const user = api.getCurrentUser();
          if (!user || user.role !== 'ADMIN') {
            window.showToast('Bạn không có quyền truy cập trang quản trị!', 'error');
            return;
          }
        }

        this.switchView(view);
      });
    });
  },

  switchView(viewName) {
    this.activeView = viewName;

    // Cập nhật nav active
    document.querySelectorAll('.nav-item').forEach(btn => {
      if (btn.getAttribute('data-view') === viewName) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Cập nhật views
    document.querySelectorAll('.view-section').forEach(sec => {
      if (sec.id === `${viewName}View`) {
        sec.classList.remove('hidden');
      } else {
        sec.classList.add('hidden');
      }
    });

    // Nếu vào calendar, yêu cầu FullCalendar render lại kích thước
    if (viewName === 'week' && window.calendarModule?.calendar) {
      setTimeout(() => {
        window.calendarModule.calendar.updateSize();
      }, 50);
    }

    // Nếu vào tasks/deadline
    if (viewName === 'deadline' && window.tasksModule) {
      window.tasksModule.loadTasks();
    }

    // Nếu vào thống kê cá nhân
    if (viewName === 'stats') {
      this.loadUserStats();
    }

    // Nếu vào admin
    if (viewName === 'admin' && window.adminModule) {
      window.adminModule.loadDashboard();
      window.adminModule.loadUsers();
    }
  },

  initToast() {
    window.showToast = (message, type = 'info') => {
      const toastEl = document.getElementById('toast');
      const toastMsg = document.getElementById('toastMsg');
      if (!toastEl || !toastMsg) return;

      toastMsg.textContent = message;
      toastEl.className = `toast show ${type}`;

      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => {
        toastEl.className = 'toast';
      }, 3500);
    };
  },

  async loadUserStats() {
    const totalEventsEl = document.getElementById('userTotalEvents');
    const completedTasksEl = document.getElementById('userCompletedTasks');
    const pendingTasksEl = document.getElementById('userPendingTasks');

    if (!api.getToken()) {
      if (totalEventsEl) totalEventsEl.textContent = '0';
      if (completedTasksEl) completedTasksEl.textContent = '0';
      if (pendingTasksEl) pendingTasksEl.textContent = '0';
      return;
    }

    try {
      const [evRes, taskRes] = await Promise.all([api.getEvents(), api.getTasks()]);
      const events = evRes?.data || [];
      const tasks = taskRes?.data || [];

      const activeEvents = events.filter(e => e.status !== 'CANCELLED').length;
      const completedTasks = tasks.filter(t => t.status === 'COMPLETED').length;
      const pendingTasks = tasks.filter(t => t.status !== 'COMPLETED').length;

      if (totalEventsEl) totalEventsEl.textContent = String(activeEvents);
      if (completedTasksEl) completedTasksEl.textContent = String(completedTasks);
      if (pendingTasksEl) pendingTasksEl.textContent = String(pendingTasks);
    } catch (err) {
      console.warn('[TimeFlow] Lỗi tải thống kê cá nhân:', err.message);
    }
  }
};

window.app = app;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    app.init();
  });
} else {
  app.init();
}
