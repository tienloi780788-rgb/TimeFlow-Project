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
    this.initGlobalFilter();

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

  normalizeSearchText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .toLowerCase()
      .trim();
  },

  refreshGlobalCategoryFilter() {
    const filterSelect = document.getElementById('globalCategoryFilter');
    if (!filterSelect) return;

    const prev = filterSelect.value;
    const merged = [];
    const seen = new Set();
    const sources = [
      ...(window.calendarModule?.categories || []),
      ...(window.tasksModule?.categories || [])
    ];
    sources.forEach(cat => {
      const id = String(cat.category_id);
      if (!seen.has(id)) {
        seen.add(id);
        merged.push(cat);
      }
    });

    filterSelect.innerHTML = '<option value="">Tất cả danh mục</option><option value="__NONE__">Khác</option>';
    merged.forEach(cat => {
      const opt = document.createElement('option');
      opt.value = String(cat.category_id);
      opt.textContent = cat.name;
      filterSelect.appendChild(opt);
    });
    if (prev && (prev === '__NONE__' || seen.has(prev))) {
      filterSelect.value = prev;
    }
  },

  initGlobalFilter() {
    window.normalizeSearchText = (str) => this.normalizeSearchText(str);

    const searchInput = document.getElementById('globalSearchInput');
    const catSelect = document.getElementById('globalCategoryFilter');
    const dropdown = document.getElementById('globalSearchResults');

    const applyAll = (showDropdown = true) => {
      if (window.calendarModule && window.calendarModule.renderFilteredCalendarEvents) {
        window.calendarModule.renderFilteredCalendarEvents();
      }
      if (window.tasksModule && window.tasksModule.render) {
        window.tasksModule.render();
      }
      if (showDropdown) {
        this.renderGlobalSearchDropdown();
      }
    };

    if (searchInput) {
      searchInput.addEventListener('input', () => applyAll(true));
      searchInput.addEventListener('search', () => applyAll(true));
      searchInput.addEventListener('focus', () => {
        if (searchInput.value.trim()) {
          this.renderGlobalSearchDropdown();
        }
      });
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          dropdown?.classList.add('hidden');
          searchInput.blur();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          applyAll(true);
          const firstBtn = dropdown?.querySelector('.search-result-item');
          if (firstBtn) firstBtn.click();
        }
      });
    }

    if (catSelect) {
      catSelect.addEventListener('change', () => applyAll(Boolean(searchInput?.value.trim())));
    }

    document.addEventListener('click', (e) => {
      if (!dropdown || dropdown.classList.contains('hidden')) return;
      if (!e.target.closest('.topbar-search-wrap')) {
        dropdown.classList.add('hidden');
      }
    });

    window.addEventListener('auth:logout', () => {
      if (searchInput) searchInput.value = '';
      if (catSelect) catSelect.value = '';
      dropdown?.classList.add('hidden');
    });
  },

  renderGlobalSearchDropdown() {
    const dropdown = document.getElementById('globalSearchResults');
    const searchInput = document.getElementById('globalSearchInput');
    if (!dropdown || !searchInput) return;

    const rawKeyword = searchInput.value.trim();
    if (!rawKeyword) {
      dropdown.classList.add('hidden');
      dropdown.innerHTML = '';
      return;
    }

    const esc = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const matchedEvents = window.calendarModule?.getFilteredEvents
      ? window.calendarModule.getFilteredEvents()
      : [];
    const matchedTasks = window.tasksModule?.getFilteredTasks
      ? window.tasksModule.getFilteredTasks()
      : [];

    dropdown.innerHTML = '';

    if (matchedEvents.length === 0 && matchedTasks.length === 0) {
      dropdown.innerHTML = `<div class="search-results-empty">Không tìm thấy sự kiện hoặc nhiệm vụ nào khớp với "<b>${esc(rawKeyword)}</b>".</div>`;
      dropdown.classList.remove('hidden');
      return;
    }

    const fmtDateTime = (dt) => {
      if (!dt) return '';
      const clean = String(dt).replace(' ', 'T').replace('.000Z', '');
      const d = new Date(clean);
      if (isNaN(d.getTime())) return String(dt).slice(0, 16);
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    if (matchedEvents.length > 0) {
      const sec = document.createElement('div');
      sec.className = 'search-results-section-title';
      sec.textContent = `📅 Sự kiện (${matchedEvents.length})`;
      dropdown.appendChild(sec);

      matchedEvents.slice(0, 8).forEach(ev => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'search-result-item';
        const color = ev.category_color || '#7c3aed';
        const metaParts = [fmtDateTime(ev.start_at)];
        if (ev.category_name) metaParts.push(ev.category_name);
        btn.innerHTML = `
          <span class="search-result-dot" style="background:${esc(color)};"></span>
          <div class="search-result-body">
            <div class="search-result-title">${esc(ev.title)}</div>
            <div class="search-result-meta">${esc(metaParts.filter(Boolean).join(' · '))}</div>
          </div>
        `;
        btn.addEventListener('click', () => {
          dropdown.classList.add('hidden');
          this.switchView('week');
          if (ev.start_at && window.calendarModule?.calendar) {
            const startIso = String(ev.start_at).replace(' ', 'T').replace('.000Z', '');
            window.calendarModule.calendar.gotoDate(startIso);
          }
          window.calendarModule?.openEditModal?.(ev);
        });
        dropdown.appendChild(btn);
      });
    }

    if (matchedTasks.length > 0) {
      const sec = document.createElement('div');
      sec.className = 'search-results-section-title';
      sec.textContent = `📝 Ghi chú / Nhiệm vụ (${matchedTasks.length})`;
      dropdown.appendChild(sec);

      matchedTasks.slice(0, 8).forEach(task => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'search-result-item';
        const isDone = task.status === 'COMPLETED';
        const color = isDone ? '#10b981' : (task.priority === 'HIGH' ? '#ef4444' : task.priority === 'MEDIUM' ? '#f59e0b' : '#6366f1');
        const metaParts = [
          isDone ? 'Đã xong' : 'Đang làm',
          task.due_at ? `Hạn ${fmtDateTime(task.due_at)}` : 'Không hạn'
        ];
        btn.innerHTML = `
          <span class="search-result-dot" style="background:${color};"></span>
          <div class="search-result-body">
            <div class="search-result-title ${isDone ? 'is-done' : ''}">${esc(task.title)}</div>
            <div class="search-result-meta">${esc(metaParts.join(' · '))}</div>
          </div>
        `;
        btn.addEventListener('click', () => {
          dropdown.classList.add('hidden');
          this.switchView('deadline');
          window.tasksModule?.openEditModal?.(task);
        });
        dropdown.appendChild(btn);
      });
    }

    dropdown.classList.remove('hidden');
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

  _statsRange: 'week',
  _statsCache: null,

  initStatsRangeTabs() {
    const container = document.getElementById('statsRangeTabs');
    if (!container || container.dataset.bound) return;
    container.dataset.bound = '1';

    container.querySelectorAll('.stats-range-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const range = btn.dataset.range || 'week';
        this._statsRange = range;
        container.querySelectorAll('.stats-range-btn').forEach(b => {
          b.classList.toggle('active', b === btn);
        });
        if (this._statsCache) {
          this.renderUserStats(this._statsCache.events, this._statsCache.tasks, this._statsCache.categories);
        } else {
          this.loadUserStats();
        }
      });
    });
  },

  async loadUserStats() {
    this.initStatsRangeTabs();

    if (!api.getToken()) {
      this._statsCache = null;
      this.renderUserStats([], [], []);
      return;
    }

    try {
      const [evRes, taskRes, catRes] = await Promise.all([
        api.getEvents(),
        api.getTasks(),
        api.getCategories().catch(() => ({ data: [] }))
      ]);
      const events = evRes?.data || [];
      const tasks = taskRes?.data || [];
      const categories = catRes?.data || [];

      this._statsCache = { events, tasks, categories };
      this.renderUserStats(events, tasks, categories);
    } catch (err) {
      console.warn('[TimeFlow] Lỗi tải thống kê cá nhân:', err.message);
    }
  },

  renderUserStats(allEvents, allTasks, categories) {
    const parseLocal = (dt) => {
      if (!dt) return null;
      const d = new Date(String(dt).replace(' ', 'T').replace('.000Z', ''));
      return isNaN(d.getTime()) ? null : d;
    };
    const fmtHours = (h) => {
      if (!h || h <= 0) return '0';
      return Number.isInteger(h) ? String(h) : h.toFixed(1).replace(/\.0$/, '');
    };
    const escapeHtml = (str) =>
      String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const now = new Date();
    const range = this._statsRange || 'week';

    // Xác định khung thời gian lọc
    const startOfWeek = new Date(now);
    const dow = now.getDay() === 0 ? 7 : now.getDay(); // T2=1 ... CN=7
    startOfWeek.setDate(now.getDate() - (dow - 1));
    startOfWeek.setHours(0, 0, 0, 0);
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6);
    endOfWeek.setHours(23, 59, 59, 999);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    const inRange = (d) => {
      if (!d) return range === 'all';
      if (range === 'week') return d >= startOfWeek && d <= endOfWeek;
      if (range === 'month') return d >= startOfMonth && d <= endOfMonth;
      return true;
    };

    const activeEvents = (allEvents || []).filter(e => e.status !== 'CANCELLED' && inRange(parseLocal(e.start_at)));
    const filteredTasks = (allTasks || []).filter(t => {
      if (range === 'all') return true;
      const ref = parseLocal(t.due_at) || parseLocal(t.created_at);
      return !ref || inRange(ref);
    });

    // Tính tổng giờ & phân bổ theo thứ trong tuần (0=T2 ... 6=CN) và theo Danh mục
    const dayLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    const dayFullNames = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ Nhật'];
    const dayHours = [0, 0, 0, 0, 0, 0, 0];
    const catMap = new Map();
    const catLookup = new Map((categories || []).map(c => [Number(c.category_id), c]));

    let totalHours = 0;
    activeEvents.forEach(ev => {
      const s = parseLocal(ev.start_at);
      const e = parseLocal(ev.end_at);
      if (!s || !e) return;
      const hrs = Math.max(0, (e.getTime() - s.getTime()) / 3600000);
      totalHours += hrs;

      const idx = s.getDay() === 0 ? 6 : s.getDay() - 1;
      dayHours[idx] += hrs;

      const catObj = ev.category_id ? catLookup.get(Number(ev.category_id)) : null;
      const catName = ev.category_name || catObj?.name || 'Khác';
      const catColor = ev.category_color || catObj?.color || '#94a3b8';
      const key = `${catName}__${catColor}`;
      const prev = catMap.get(key) || { name: catName, color: catColor, hours: 0, count: 0 };
      prev.hours += hrs;
      prev.count += 1;
      catMap.set(key, prev);
    });

    // 1. Cập nhật 4 thẻ KPI
    const totalTasks = filteredTasks.length;
    const completedTasks = filteredTasks.filter(t => t.status === 'COMPLETED').length;
    const pendingTasks = totalTasks - completedTasks;
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    const overdueCount = filteredTasks.filter(t => {
      if (t.status === 'COMPLETED') return false;
      const due = parseLocal(t.due_at);
      return due && due.getTime() < now.getTime();
    }).length;

    let maxIdx = -1;
    let maxHours = 0;
    dayHours.forEach((h, i) => {
      if (h > maxHours) {
        maxHours = h;
        maxIdx = i;
      }
    });

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setText('userTotalEvents', String(activeEvents.length));
    setText('userTotalHoursSub', `${fmtHours(totalHours)} giờ tổng cộng`);
    setText('userCompletionRate', `${completionRate}%`);
    setText('userCompletedTasks', String(completedTasks));
    setText('userTotalTasks', String(totalTasks));
    setText('userPendingTasks', String(pendingTasks));

    const overdueEl = document.getElementById('userOverdueSub');
    if (overdueEl) {
      if (overdueCount > 0) {
        overdueEl.textContent = `⚠️ ${overdueCount} việc đã quá hạn`;
        overdueEl.classList.add('danger');
      } else {
        overdueEl.textContent = 'Không có việc quá hạn';
        overdueEl.classList.remove('danger');
      }
    }

    if (maxIdx >= 0 && maxHours > 0) {
      setText('userBusiestDay', dayFullNames[maxIdx]);
      setText('userBusiestDaySub', `${fmtHours(maxHours)} giờ hoạt động`);
    } else {
      setText('userBusiestDay', '—');
      setText('userBusiestDaySub', 'Chưa có dữ liệu');
    }

    // 2. Biểu đồ cột T2 -> CN
    setText('statsWeeklyTotalHint', `${fmtHours(totalHours)} giờ`);
    const weeklyEl = document.getElementById('statsWeeklyChart');
    if (weeklyEl) {
      const todayIdx = now.getDay() === 0 ? 6 : now.getDay() - 1;
      const maxBar = Math.max(...dayHours, 1);
      weeklyEl.innerHTML = dayHours.map((h, i) => {
        const pct = h > 0 ? Math.max(8, Math.round((h / maxBar) * 100)) : 0;
        const valText = h > 0 ? `${fmtHours(h)}h` : '';
        return `
          <div class="wbar-col ${i === todayIdx ? 'is-today' : ''}" title="${dayFullNames[i]}: ${fmtHours(h)} giờ">
            <div class="wbar-val">${valText}</div>
            <div class="wbar-track">
              <div class="wbar-fill" style="height: ${pct}%"></div>
            </div>
            <div class="wbar-lbl">${dayLabels[i]}</div>
          </div>
        `;
      }).join('');
    }

    // 3. Biểu đồ Donut theo Danh mục
    const catList = Array.from(catMap.values()).sort((a, b) => b.hours - a.hours);
    setText('statsCatTotalHint', `${catList.length} danh mục`);
    setText('statsDonutCenterVal', `${fmtHours(totalHours)}h`);

    const donutEl = document.getElementById('statsCategoryDonut');
    const legendEl = document.getElementById('statsCategoryLegend');
    if (donutEl && legendEl) {
      if (catList.length === 0 || totalHours <= 0) {
        donutEl.style.background = 'var(--surface2)';
        legendEl.innerHTML = '<div class="stats-empty-msg">Chưa có sự kiện trong khoảng thời gian này.</div>';
      } else {
        let acc = 0;
        const stops = catList.map(c => {
          const pct = (c.hours / totalHours) * 100;
          const start = acc;
          acc += pct;
          return `${c.color} ${start.toFixed(1)}% ${acc.toFixed(1)}%`;
        });
        donutEl.style.background = `conic-gradient(${stops.join(', ')})`;

        legendEl.innerHTML = catList.map(c => {
          const pct = Math.round((c.hours / totalHours) * 100);
          return `
            <div class="cat-legend-item">
              <div class="cat-legend-left">
                <span class="cat-legend-dot" style="background:${c.color}"></span>
                <span class="cat-legend-name">${escapeHtml(c.name)}</span>
              </div>
              <span class="cat-legend-meta">${fmtHours(c.hours)}h (${pct}%)</span>
            </div>
          `;
        }).join('');
      }
    }

    // 4. Phân bổ nhiệm vụ theo Mức ưu tiên (dùng toàn bộ nhiệm vụ để có cái nhìn tổng quan)
    const prioEl = document.getElementById('statsPriorityBars');
    if (prioEl) {
      const tasksAll = allTasks || [];
      const totalAll = Math.max(tasksAll.length, 1);
      const groups = [
        { key: 'HIGH', label: '🔴 Ưu tiên Cao', color: '#ef4444' },
        { key: 'MEDIUM', label: '🟠 Ưu tiên Trung bình', color: '#f59e0b' },
        { key: 'LOW', label: '🟢 Ưu tiên Thấp', color: '#10b981' }
      ];
      prioEl.innerHTML = groups.map(g => {
        const items = tasksAll.filter(t => (t.priority || 'MEDIUM') === g.key);
        const done = items.filter(t => t.status === 'COMPLETED').length;
        const pct = tasksAll.length > 0 ? Math.round((items.length / totalAll) * 100) : 0;
        return `
          <div class="pbar-row">
            <div class="pbar-head">
              <span>${g.label}</span>
              <span>${items.length} việc (${done} xong)</span>
            </div>
            <div class="pbar-track">
              <div class="pbar-fill" style="width:${pct}%; background:${g.color};"></div>
            </div>
          </div>
        `;
      }).join('');
    }

    // 5. Việc cần chú ý (nhiệm vụ chưa xong, ưu tiên quá hạn & sắp đến hạn)
    const attnEl = document.getElementById('statsAttentionList');
    if (attnEl) {
      const pendingList = (allTasks || [])
        .filter(t => t.status !== 'COMPLETED')
        .map(t => ({ task: t, due: parseLocal(t.due_at) }))
        .sort((a, b) => {
          if (a.due && b.due) return a.due.getTime() - b.due.getTime();
          if (a.due) return -1;
          if (b.due) return 1;
          return 0;
        })
        .slice(0, 5);

      if (pendingList.length === 0) {
        attnEl.innerHTML = '<div class="stats-empty-msg">🎉 Tuyệt vời! Bạn không có nhiệm vụ nào tồn đọng.</div>';
      } else {
        const pad = (n) => String(n).padStart(2, '0');
        attnEl.innerHTML = '';
        pendingList.forEach(({ task, due }) => {
          const item = document.createElement('div');
          item.className = 'attn-item';
          let badgeClass = 'normal';
          let badgeText = 'Không hạn';

          if (due) {
            const diffHrs = (due.getTime() - now.getTime()) / 3600000;
            const dateLbl = `${pad(due.getDate())}/${pad(due.getMonth() + 1)} ${pad(due.getHours())}:${pad(due.getMinutes())}`;
            if (diffHrs < 0) {
              badgeClass = 'overdue';
              badgeText = `Quá hạn · ${dateLbl}`;
            } else if (diffHrs <= 24) {
              badgeClass = 'soon';
              badgeText = `Sắp hạn · ${dateLbl}`;
            } else {
              badgeText = dateLbl;
            }
          }

          item.innerHTML = `
            <span class="attn-title">${escapeHtml(task.title)}</span>
            <span class="attn-badge ${badgeClass}">${badgeText}</span>
          `;
          item.addEventListener('click', () => {
            this.switchView('deadline');
          });
          attnEl.appendChild(item);
        });
      }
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
