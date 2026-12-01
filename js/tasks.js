/**
 * js/tasks.js
 * Quản lý trang "Ghi chú":
 * - Hỗ trợ 2 chế độ xem: "Ma trận" (Eisenhower - Mặc định) & "Dạng bảng tuần" (7 cột theo ngày)
 * - Nút chuyển đổi (Toggle) giữa 2 chế độ ở góc trên bên phải
 * - Điều hướng theo tuần (Trước, Sau, Hôm nay)
 * - Tương tác tạo/sửa/xóa nhiệm vụ theo chuẩn SPA
 */
const tasksModule = {
  tasks: [],
  categories: [],
  selectedTask: null,
  currentMode: 'matrix', // 'matrix' hoặc 'board'
  currentWeekDate: new Date(),

  async init() {
    this.bindEvents();
    await this.loadCategories();
    if (api.getToken()) {
      await this.loadTasks();
    }

    window.addEventListener('auth:loginSuccess', async () => {
      await this.loadCategories();
      await this.loadTasks();
    });

    window.addEventListener('auth:logout', () => {
      this.tasks = [];
      this.render();
    });
  },

  async loadCategories() {
    const defaultCats = [
      { category_id: 4, name: 'Dự án', color: '#ec4899' },
      { category_id: 5, name: 'Cá nhân', color: '#8b5cf6' }
    ];
    try {
      const res = await api.getCategories('TASK');
      if (res && res.data && res.data.length > 0) {
        this.categories = res.data;
      } else {
        this.categories = defaultCats;
      }
    } catch (err) {
      this.categories = defaultCats;
    }
    this.renderCategoryOptions();
  },

  renderCategoryOptions() {
    const select = document.getElementById('taskCategorySelect');
    if (select) {
      select.innerHTML = '<option value="">Khác</option>';
      this.categories.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat.category_id;
        opt.textContent = cat.name;
        select.appendChild(opt);
      });
    }
    if (window.app?.refreshGlobalCategoryFilter) {
      window.app.refreshGlobalCategoryFilter();
    }
  },

  async loadTasks() {
    try {
      const res = await api.getTasks();
      this.tasks = res.data || [];
      this.render();
    } catch (err) {
      console.error('Lỗi tải tasks:', err.message);
    }
  },

  bindEvents() {
    // Nút thêm nhiệm vụ chính
    const addTaskBtn = document.getElementById('openAddTaskBtn');
    if (addTaskBtn) {
      addTaskBtn.addEventListener('click', () => this.openCreateModal());
    }

    // Nút chuyển đổi chế độ xem: Ma trận <-> Dạng bảng tuần
    const toggleBtn = document.getElementById('toggleNotesViewBtn');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => this.toggleViewMode());
    }

    // Điều hướng tuần
    const prevBtn = document.getElementById('notesPrevWeekBtn');
    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        this.currentWeekDate.setDate(this.currentWeekDate.getDate() - 7);
        this.render();
      });
    }

    const nextBtn = document.getElementById('notesNextWeekBtn');
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        this.currentWeekDate.setDate(this.currentWeekDate.getDate() + 7);
        this.render();
      });
    }

    const todayBtn = document.getElementById('notesTodayBtn');
    if (todayBtn) {
      todayBtn.addEventListener('click', () => {
        this.currentWeekDate = new Date();
        this.render();
      });
    }

    // Các nút thêm nhanh trong 4 ô ma trận (điền sẵn Quan trọng + Deadline khẩn cấp nếu cần)
    document.querySelectorAll('.btn-quick-add').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const priority = e.currentTarget.dataset.priority || 'MEDIUM';
        const quadrant = e.currentTarget.dataset.quadrant || '';
        let prefillDue = null;

        // Ô Làm ngay hoặc Uỷ quyền (Khẩn cấp <= 7 ngày) -> gợi ý sẵn hạn chót ngày mai 23:59
        if (quadrant === 'do' || quadrant === 'delegate') {
          const d = new Date();
          d.setDate(d.getDate() + 1);
          const pad = (n) => String(n).padStart(2, '0');
          prefillDue = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T23:59`;
        }

        this.openCreateModal(prefillDue, priority);
      });
    });

    // Form Task Modal
    const form = document.getElementById('taskForm');
    if (form) {
      form.addEventListener('submit', (e) => this.handleSubmit(e));
    }

    const closeBtn = document.getElementById('closeTaskModal');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => this.closeModal());
    }

    // Đóng khi click ngoài backdrop modal task
    const taskModal = document.getElementById('taskModal');
    if (taskModal) {
      taskModal.addEventListener('click', (e) => {
        if (e.target === taskModal) this.closeModal();
      });
    }

    const deleteBtn = document.getElementById('deleteTaskBtn');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => this.handleDelete());
    }
  },

  toggleViewMode() {
    this.currentMode = this.currentMode === 'matrix' ? 'board' : 'matrix';
    this.render();
  },

  getMonday(d) {
    const date = new Date(d);
    const day = date.getDay();
    const diff = (day + 6) % 7;
    date.setDate(date.getDate() - diff);
    date.setHours(0, 0, 0, 0);
    return date;
  },

  updateWeekTitle() {
    const mon = this.getMonday(this.currentWeekDate);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);

    const pad = (n) => String(n).padStart(2, '0');
    const title = `${pad(mon.getDate())}/${pad(mon.getMonth() + 1)} – ${pad(sun.getDate())}/${pad(sun.getMonth() + 1)}/${sun.getFullYear()}`;

    const titleEl = document.getElementById('notesWeekTitle');
    if (titleEl) titleEl.textContent = title;
  },

  render() {
    this.updateWeekTitle();

    const matrixSubView = document.getElementById('notesMatrixSubView');
    const boardSubView = document.getElementById('notesBoardSubView');
    const toggleIcon = document.getElementById('toggleNotesIcon');
    const toggleText = document.getElementById('toggleNotesText');

    if (this.currentMode === 'matrix') {
      // Chế độ Ma trận
      matrixSubView?.classList.remove('hidden');
      boardSubView?.classList.add('hidden');
      if (toggleIcon) toggleIcon.textContent = '🗓';
      if (toggleText) toggleText.textContent = 'Xem tuần';
      this.renderMatrix();
    } else {
      // Chế độ Dạng bảng tuần
      matrixSubView?.classList.add('hidden');
      boardSubView?.classList.remove('hidden');
      if (toggleIcon) toggleIcon.textContent = '🧩';
      if (toggleText) toggleText.textContent = 'Ma trận';
      this.renderWeeklyBoard();
    }
  },

  getFilteredTasks() {
    const norm = (s) => window.normalizeSearchText
      ? window.normalizeSearchText(s)
      : String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase().trim();

    const keyword = norm(document.getElementById('globalSearchInput')?.value || '');
    const catFilter = document.getElementById('globalCategoryFilter')?.value || '';
    const catLookup = new Map((this.categories || []).map(c => [String(c.category_id), c.name]));

    return (this.tasks || []).filter(t => {
      if (keyword) {
        const catName = t.category_name || catLookup.get(String(t.category_id || '')) || '';
        const hay = norm(`${t.title || ''} ${t.description || ''} ${catName}`);
        if (!hay.includes(keyword)) return false;
      }
      if (catFilter === '__NONE__') {
        if (t.category_id) return false;
      } else if (catFilter) {
        if (String(t.category_id || '') !== catFilter) return false;
      }
      return true;
    });
  },

  renderMatrix() {
    const q1List = document.getElementById('quadrantDoList');
    const q2List = document.getElementById('quadrantPlanList');
    const q3List = document.getElementById('quadrantDelegateList');
    const q4List = document.getElementById('quadrantDropList');

    if (!q1List || !q2List || !q3List || !q4List) return;

    q1List.innerHTML = '';
    q2List.innerHTML = '';
    q3List.innerHTML = '';
    q4List.innerHTML = '';

    const now = new Date();
    const nowMs = now.getTime();
    const URGENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // Khẩn cấp: hạn <= 7 ngày (1 tuần) hoặc đã quá hạn

    // Sắp xếp việc chưa xong lên trên, việc đã hoàn thành xuống dưới trong cùng ô
    const orderedTasks = [...this.getFilteredTasks()].sort((a, b) => {
      const aDone = a.status === 'COMPLETED' ? 1 : 0;
      const bDone = b.status === 'COMPLETED' ? 1 : 0;
      return aDone - bDone;
    });

    orderedTasks.forEach(task => {
      const isCompleted = task.status === 'COMPLETED';
      const dueDate = task.due_at ? new Date(String(task.due_at).replace(' ', 'T').replace('.000Z', '')) : null;
      const validDue = dueDate && !isNaN(dueDate.getTime()) ? dueDate : null;
      const isOverdue = Boolean(validDue && validDue.getTime() < nowMs && !isCompleted);

      const itemEl = document.createElement('div');
      itemEl.className = `task-card-pill ${isCompleted ? 'completed' : ''} ${isOverdue ? 'overdue' : ''}`;
      itemEl.innerHTML = `
        <div class="task-check-circle" title="${isCompleted ? 'Mở lại nhiệm vụ' : 'Đánh dấu hoàn thành'}">
          ${isCompleted ? '✓' : ''}
        </div>
        <div class="task-body-content">
          <div class="task-name">${this.escapeHtml(task.title)}</div>
          ${task.due_at ? `<div class="task-due-badge ${isOverdue ? 'text-danger' : ''}">⏰ ${task.due_at.slice(0, 16)}</div>` : ''}
        </div>
      `;

      itemEl.querySelector('.task-check-circle').addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleStatus(task.task_id, task.status);
      });

      itemEl.addEventListener('click', () => this.openEditModal(task));

      // Phân loại Ma trận Eisenhower theo 2 trục độc lập:
      // - Trục Quan trọng: priority HIGH hoặc MEDIUM (LOW = Không quan trọng)
      // - Trục Khẩn cấp: có deadline và còn <= 7 ngày hoặc quá hạn (Không deadline hoặc > 7 ngày = Không khẩn cấp)
      const isImportant = task.priority === 'HIGH' || task.priority === 'MEDIUM';
      const isUrgent = Boolean(validDue && (validDue.getTime() - nowMs) <= URGENT_WINDOW_MS);

      if (isImportant && isUrgent) {
        q1List.appendChild(itemEl); // LÀM NGAY (Quan trọng · Khẩn cấp)
      } else if (isImportant && !isUrgent) {
        q2List.appendChild(itemEl); // LÊN LỊCH (Quan trọng · Không khẩn cấp)
      } else if (!isImportant && isUrgent) {
        q3List.appendChild(itemEl); // UỶ QUYỀN (Không quan trọng · Khẩn cấp)
      } else {
        q4List.appendChild(itemEl); // LOẠI BỎ (Không quan trọng · Không khẩn cấp)
      }
    });

    // Ẩn/Hiện placeholder hints
    const updateHint = (hintId, listEl) => {
      const hint = document.getElementById(hintId);
      if (hint) {
        hint.style.display = listEl.children.length === 0 ? 'block' : 'none';
      }
    };
    updateHint('hintDo', q1List);
    updateHint('hintPlan', q2List);
    updateHint('hintDelegate', q3List);
    updateHint('hintDrop', q4List);
  },

  renderWeeklyBoard() {
    const container = document.getElementById('weeklyBoardContainer');
    if (!container) return;
    container.innerHTML = '';

    const mon = this.getMonday(this.currentWeekDate);
    const dayNames = ['THỨ 2', 'THỨ 3', 'THỨ 4', 'THỨ 5', 'THỨ 6', 'THỨ 7', 'CN'];
    const placeholders = [
      'Ghi deadline / việc cần làm cho thứ hai...',
      'Ghi deadline / việc cần làm cho thứ ba...',
      'Ghi deadline / việc cần làm cho thứ tư...',
      'Ghi deadline / việc cần làm cho thứ năm...',
      'Ghi deadline / việc cần làm cho thứ sáu...',
      'Ghi deadline / việc cần làm cho thứ bảy...',
      'Ghi deadline / việc cần làm cho chủ nhật...'
    ];

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const pad = (n) => String(n).padStart(2, '0');

    for (let i = 0; i < 7; i++) {
      const colDate = new Date(mon);
      colDate.setDate(mon.getDate() + i);
      const isToday = colDate.getTime() === today.getTime();
      const dateStr = `${colDate.getFullYear()}-${pad(colDate.getMonth() + 1)}-${pad(colDate.getDate())}`;

      // Lọc các tasks có due_at thuộc ngày này (kết hợp tìm kiếm & lọc danh mục)
      const dayTasks = this.getFilteredTasks().filter(t => t.due_at && t.due_at.startsWith(dateStr));

      const colEl = document.createElement('div');
      colEl.className = `weekly-col ${isToday ? 'is-today-col' : ''}`;

      colEl.innerHTML = `
        <div class="weekly-col-head">
          <div class="col-dow">${dayNames[i]}</div>
          <div class="col-dom ${isToday ? 'is-today-badge' : ''}">${colDate.getDate()}</div>
        </div>
        <div class="weekly-col-body ${isToday ? 'today-dashed-border' : ''}">
          <div class="col-task-list"></div>
          <div class="col-placeholder" style="display: ${dayTasks.length === 0 ? 'block' : 'none'};">
            ${placeholders[i]}
          </div>
        </div>
      `;

      const listEl = colEl.querySelector('.col-task-list');

      dayTasks.forEach(task => {
        const isCompleted = task.status === 'COMPLETED';
        const card = document.createElement('div');
        card.className = `board-task-card ${isCompleted ? 'completed' : ''}`;
        card.innerHTML = `
          <div class="board-task-check">${isCompleted ? '✓' : ''}</div>
          <div class="board-task-title">${this.escapeHtml(task.title)}</div>
        `;
        card.querySelector('.board-task-check').addEventListener('click', (e) => {
          e.stopPropagation();
          this.toggleStatus(task.task_id, task.status);
        });
        card.addEventListener('click', () => this.openEditModal(task));
        listEl.appendChild(card);
      });

      // Bấm vào thân cột để tạo nhanh nhiệm vụ cho ngày đó
      colEl.querySelector('.weekly-col-body').addEventListener('click', (e) => {
        if (e.target.closest('.board-task-card')) return;
        this.openCreateModal(`${dateStr}T17:00`);
      });

      container.appendChild(colEl);
    }
  },

  openCreateModal(prefillDue = null, prefillPriority = 'MEDIUM') {
    this.selectedTask = null;
    const modal = document.getElementById('taskModal');
    const titleEl = document.getElementById('taskModalTitle');
    const deleteBtn = document.getElementById('deleteTaskBtn');
    if (!modal) return;

    modal.classList.add('active');
    if (titleEl) titleEl.textContent = 'Thêm ghi chú / nhiệm vụ';
    if (deleteBtn) deleteBtn.classList.add('hidden');

    const form = document.getElementById('taskForm');
    if (form) form.reset();

    const prioritySelect = document.getElementById('taskPrioritySelect');
    if (prioritySelect) prioritySelect.value = prefillPriority;

    const dueInput = document.getElementById('taskDueInput');
    if (dueInput && prefillDue) {
      dueInput.value = prefillDue.slice(0, 16);
    }

    const remSelect = document.getElementById('taskReminderSelect');
    if (remSelect) remSelect.value = '';
    this._currentTaskReminder = null;
  },

  openEditModal(task) {
    this.selectedTask = task;
    const modal = document.getElementById('taskModal');
    const titleEl = document.getElementById('taskModalTitle');
    const deleteBtn = document.getElementById('deleteTaskBtn');
    if (!modal) return;

    modal.classList.add('active');
    if (titleEl) titleEl.textContent = 'Chỉnh sửa ghi chú / nhiệm vụ';
    if (deleteBtn) deleteBtn.classList.remove('hidden');

    document.getElementById('taskTitleInput').value = task.title || '';
    document.getElementById('taskDescInput').value = task.description || '';
    document.getElementById('taskPrioritySelect').value = task.priority || 'MEDIUM';
    document.getElementById('taskCategorySelect').value = task.category_id || '';

    const dueInput = document.getElementById('taskDueInput');
    if (dueInput && task.due_at) {
      dueInput.value = task.due_at.replace(' ', 'T').slice(0, 16);
    }

    const remSelect = document.getElementById('taskReminderSelect');
    this._currentTaskReminder = null;
    if (remSelect) {
      remSelect.value = '';
      api.getReminders().then(res => {
        const found = (res?.data || []).find(r => Number(r.task_id) === Number(task.task_id));
        if (found) {
          this._currentTaskReminder = found;
          remSelect.value = String(found.remind_before);
        }
      }).catch(() => {});
    }
  },

  closeModal() {
    const modal = document.getElementById('taskModal');
    if (modal) modal.classList.remove('active');
    this.selectedTask = null;
  },

  async handleSubmit(e) {
    e.preventDefault();
    const title = document.getElementById('taskTitleInput')?.value.trim();
    const description = document.getElementById('taskDescInput')?.value.trim();
    const dueRaw = document.getElementById('taskDueInput')?.value;
    const priority = document.getElementById('taskPrioritySelect')?.value || 'MEDIUM';
    const status = this.selectedTask ? (this.selectedTask.status || 'PENDING') : 'PENDING';
    const category_id = document.getElementById('taskCategorySelect')?.value || null;

    if (!title) {
      if (window.showToast) window.showToast('Vui lòng nhập tiêu đề ghi chú!', 'error');
      return;
    }

    const payload = {
      title,
      description: description || null,
      priority,
      status,
      due_at: dueRaw ? dueRaw.replace('T', ' ') + ':00' : null,
      category_id: category_id ? Number(category_id) : null
    };

    try {
      let savedTaskId = this.selectedTask ? this.selectedTask.task_id : null;

      if (this.selectedTask) {
        await api.updateTask(this.selectedTask.task_id, payload);
        if (window.showToast) window.showToast('Cập nhật thành công!', 'success');
      } else {
        const res = await api.createTask(payload);
        savedTaskId = res?.data?.task_id || null;
        if (window.showToast) window.showToast('Thêm mới thành công!', 'success');
      }

      const remindVal = document.getElementById('taskReminderSelect')?.value;
      if (savedTaskId && window.calendarModule?.syncReminder) {
        if (remindVal && !payload.due_at) {
          if (window.showToast) window.showToast('Lưu ý: Cần có Hạn chót (Deadline) để đặt nhắc nhở.', 'warning');
        } else {
          await window.calendarModule.syncReminder({ task_id: Number(savedTaskId) }, remindVal, this._currentTaskReminder);
        }
      }

      this.closeModal();
      await this.loadTasks();
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    }
  },

  async toggleStatus(taskId, currentStatus) {
    const nextStatus = currentStatus === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
    try {
      await api.updateTaskStatus(taskId, nextStatus);
      if (window.showToast) {
        window.showToast(nextStatus === 'COMPLETED' ? 'Đã hoàn thành! 🎉' : 'Đã mở lại ghi chú.', 'success');
      }
      await this.loadTasks();
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    }
  },

  async handleDelete() {
    if (!this.selectedTask) return;
    if (!confirm(`Bạn có chắc muốn xóa "${this.selectedTask.title}"?`)) return;

    try {
      await api.deleteTask(this.selectedTask.task_id);
      if (window.showToast) window.showToast('Đã xóa thành công.', 'success');
      this.closeModal();
      await this.loadTasks();
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    }
  },

  escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  }
};

window.tasksModule = tasksModule;
