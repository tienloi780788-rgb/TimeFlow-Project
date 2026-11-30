/**
 * js/admin.js
 * Quản lý Dashboard Admin và danh sách Người dùng
 */
const adminModule = {
  async init() {
    this.bindEvents();

    window.addEventListener('auth:loginSuccess', (e) => {
      if (e.detail?.role === 'ADMIN') {
        this.loadDashboard();
        this.loadUsers();
      }
    });
  },

  bindEvents() {
    const searchInput = document.getElementById('adminUserSearch');
    if (searchInput) {
      searchInput.addEventListener('input', this.debounce(() => this.loadUsers(), 400));
    }

    const roleFilter = document.getElementById('adminRoleFilter');
    if (roleFilter) {
      roleFilter.addEventListener('change', () => this.loadUsers());
    }

    const statusFilter = document.getElementById('adminStatusFilter');
    if (statusFilter) {
      statusFilter.addEventListener('change', () => this.loadUsers());
    }
  },

  async loadDashboard() {
    try {
      const res = await api.getAdminDashboard();
      const data = res.data;

      document.getElementById('statTotalUsers').textContent = data.users?.total_users || 0;
      document.getElementById('statActiveUsers').textContent = data.users?.active_users || 0;
      document.getElementById('statTotalEvents').textContent = data.events?.total_events || 0;
      document.getElementById('statTotalTasks').textContent = data.tasks?.total_tasks || 0;
    } catch (err) {
      console.warn('Lỗi tải admin dashboard:', err.message);
    }
  },

  async loadUsers() {
    const q = document.getElementById('adminUserSearch')?.value.trim();
    const role = document.getElementById('adminRoleFilter')?.value;
    const status = document.getElementById('adminStatusFilter')?.value;

    const tbody = document.getElementById('adminUserTableBody');
    if (!tbody) return;

    try {
      const res = await api.getAdminUsers({ q, role, status });
      const users = res.data || [];

      tbody.innerHTML = '';
      if (users.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:16px;">Không tìm thấy người dùng phù hợp.</td></tr>';
        return;
      }

      const currentUser = api.getCurrentUser();

      users.forEach(u => {
        const isSelf = currentUser && currentUser.user_id === u.user_id;
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>#${u.user_id}</td>
          <td><b>${this.escapeHtml(u.name)}</b></td>
          <td>${this.escapeHtml(u.email)}</td>
          <td><span class="badge ${u.role === 'ADMIN' ? 'badge-primary' : 'badge-gray'}">${u.role}</span></td>
          <td><span class="badge ${u.status === 'ACTIVE' ? 'badge-success' : 'badge-danger'}">${u.status}</span></td>
          <td>
            ${isSelf ? '<span class="text-muted">(Chính bạn)</span>' : `
              <button class="btn-sm ${u.status === 'ACTIVE' ? 'btn-warning' : 'btn-success'} toggle-status-btn">
                ${u.status === 'ACTIVE' ? 'Khóa' : 'Mở'}
              </button>
              <button class="btn-sm btn-danger delete-user-btn">Xóa</button>
            `}
          </td>
        `;

        if (!isSelf) {
          tr.querySelector('.toggle-status-btn')?.addEventListener('click', () => {
            const nextStatus = u.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
            this.handleToggleStatus(u.user_id, nextStatus, u.name);
          });

          tr.querySelector('.delete-user-btn')?.addEventListener('click', () => {
            this.handleDeleteUser(u.user_id, u.name);
          });
        }

        tbody.appendChild(tr);
      });
    } catch (err) {
      console.error('Lỗi tải danh sách người dùng:', err.message);
    }
  },

  async handleToggleStatus(userId, status, name) {
    if (!confirm(`Bạn có chắc muốn ${status === 'LOCKED' ? 'KHÓA' : 'MỞ KHÓA'} tài khoản "${name}"?`)) return;

    try {
      await api.updateUserStatus(userId, status);
      if (window.showToast) window.showToast('Cập nhật trạng thái người dùng thành công!', 'success');
      await this.loadUsers();
      await this.loadDashboard();
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    }
  },

  async handleDeleteUser(userId, name) {
    if (!confirm(`CẢNH BÁO: Xóa người dùng "${name}" sẽ xóa toàn bộ sự kiện và dữ liệu liên quan. Bạn có chắc không?`)) return;

    try {
      await api.deleteUser(userId);
      if (window.showToast) window.showToast('Đã xóa người dùng.', 'success');
      await this.loadUsers();
      await this.loadDashboard();
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    }
  },

  debounce(fn, delay) {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), delay);
    };
  },

  escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  }
};

window.adminModule = adminModule;
