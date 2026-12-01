/**
 * js/calendar.js
 * Quản lý lịch FullCalendar: Day View, Week View, Month View
 * Hỗ trợ kéo thả (drag & drop) đồng bộ API, tạo/sửa sự kiện, cảnh báo trùng lịch
 * Giao diện và Modal hoạt động thiết kế theo phong cách gốc TimeFlow
 */
const calendarModule = {
  calendar: null,
  events: [],
  categories: [],
  selectedEvent: null,
  currentModalDate: new Date(),
  _liveTimerId: null,
  _currentLiveEvent: null,

  async init() {
    this.bindEvents();
    this.initFullCalendar();
    this.startLiveCountdown();

    // Tải danh mục ngay cả khi chưa đăng nhập (dùng danh mục mặc định)
    await this.loadCategories();

    if (api.getToken()) {
      await this.loadEvents();
    }

    // Lắng nghe sự kiện đăng nhập / đăng xuất
    window.addEventListener('auth:loginSuccess', async () => {
      await this.loadCategories();
      await this.loadEvents();
    });

    window.addEventListener('auth:logout', () => {
      this.events = [];
      if (this.calendar) {
        this.calendar.removeAllEvents();
      }
      this.updateLiveCountdown();
    });
  },

  startLiveCountdown() {
    const banner = document.getElementById('liveEventBanner');
    if (banner && !banner.dataset.boundClick) {
      banner.dataset.boundClick = '1';
      banner.addEventListener('click', () => {
        if (this._currentLiveEvent) {
          this.openEditModal(this._currentLiveEvent);
        }
      });
    }

    if (this._liveTimerId) clearInterval(this._liveTimerId);
    this.updateLiveCountdown();
    this._liveTimerId = setInterval(() => this.updateLiveCountdown(), 1000);
  },

  updateLiveCountdown() {
    const banner = document.getElementById('liveEventBanner');
    if (!banner) return;

    const nowMs = Date.now();
    const parseLocalMs = (dtStr) => {
      if (!dtStr) return NaN;
      const clean = String(dtStr).replace(' ', 'T').replace('.000Z', '');
      return new Date(clean).getTime();
    };

    const validEvents = (this.events || [])
      .map(ev => ({ ev, startMs: parseLocalMs(ev.start_at), endMs: parseLocalMs(ev.end_at) }))
      .filter(item => item.ev.status !== 'CANCELLED' && !isNaN(item.startMs) && !isNaN(item.endMs));

    // 1. Ưu tiên sự kiện ĐANG DIỄN RA (start <= now < end)
    const active = validEvents
      .filter(item => item.startMs <= nowMs && nowMs < item.endMs)
      .sort((a, b) => a.endMs - b.endMs)[0];

    // 2. Nếu không có sự kiện đang diễn ra -> tìm sự kiện SẮP DIỄN RA gần nhất trong tương lai
    const upcoming = !active
      ? validEvents
          .filter(item => item.startMs > nowMs)
          .sort((a, b) => a.startMs - b.startMs)[0]
      : null;

    const target = active || upcoming;
    if (!target) {
      this._currentLiveEvent = null;
      banner.classList.add('hidden');
      return;
    }

    const isOngoing = Boolean(active);
    const { ev, startMs, endMs } = target;
    this._currentLiveEvent = ev;

    const pad = (n) => String(n).padStart(2, '0');
    const fmtHm = (ms) => {
      const d = new Date(ms);
      return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const remainingSec = Math.max(0, Math.ceil(((isOngoing ? endMs : startMs) - nowMs) / 1000));
    const totalHours = Math.floor(remainingSec / 3600);
    const mins = Math.floor((remainingSec % 3600) / 60);
    const secs = remainingSec % 60;
    const timerStr = totalHours > 0
      ? `${pad(totalHours)}:${pad(mins)}:${pad(secs)}`
      : `${pad(mins)}:${pad(secs)}`;

    let catName = ev.category_name || '';
    if (!catName && ev.category_id) {
      const foundCat = (this.categories || []).find(c => Number(c.category_id) === Number(ev.category_id));
      if (foundCat) catName = foundCat.name;
    }

    const statusTextEl = document.getElementById('liveEventStatusText');
    const titleEl = document.getElementById('liveEventTitle');
    const catEl = document.getElementById('liveEventCategory');
    const metaEl = document.getElementById('liveEventTimeMeta');
    const labelEl = document.getElementById('liveEventCountdownLabel');
    const timerEl = document.getElementById('liveEventTimer');

    if (titleEl) titleEl.textContent = ev.title || 'Hoạt động';
    if (catEl) catEl.textContent = (catName || 'KHÁC').toUpperCase();
    if (timerEl) timerEl.textContent = timerStr;

    banner.classList.remove('warn-orange', 'warn-red', 'upcoming-mode');

    if (isOngoing) {
      const totalMins = Math.max(1, Math.round((endMs - startMs) / 60000));
      if (statusTextEl) statusTextEl.textContent = '• ĐANG DIỄN RA';
      if (metaEl) metaEl.textContent = `${fmtHm(startMs)} – ${fmtHm(endMs)} · ${totalMins} phút`;
      if (labelEl) labelEl.textContent = 'CÒN LẠI';

      // Đổi màu theo thời gian còn lại: > 5 phút: tím | <= 5 phút: cam | <= 1 phút: đỏ
      if (remainingSec <= 60) {
        banner.classList.add('warn-red');
      } else if (remainingSec <= 300) {
        banner.classList.add('warn-orange');
      }
    } else {
      const nowDate = new Date(nowMs);
      const startDate = new Date(startMs);
      const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const tomorrow = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1);

      let dayLabelLower = `${pad(startDate.getDate())}/${pad(startDate.getMonth() + 1)}`;
      if (dayKey(startDate) === dayKey(nowDate)) {
        dayLabelLower = 'hôm nay';
      } else if (dayKey(startDate) === dayKey(tomorrow)) {
        dayLabelLower = 'ngày mai';
      }

      if (statusTextEl) statusTextEl.textContent = `○ SẮP DIỄN RA · ${dayLabelLower.toUpperCase()}`;
      if (metaEl) metaEl.textContent = `${fmtHm(startMs)} – ${fmtHm(endMs)} · ${dayLabelLower}`;
      if (labelEl) labelEl.textContent = 'BẮT ĐẦU SAU';

      // Sự kiện sắp tới luôn giữ 1 màu tím đồng nhất + chấm vàng/cam
      banner.classList.add('upcoming-mode');
    }

    banner.classList.remove('hidden');
  },

  initFullCalendar() {
    const calendarEl = document.getElementById('calendar') || document.getElementById('fullCalendarEl');
    if (!calendarEl) {
      console.warn('[TimeFlow] Không tìm thấy phần tử chứa lịch (#calendar / #fullCalendarEl)');
      return;
    }
    if (typeof FullCalendar === 'undefined') {
      console.error('[TimeFlow] Thư viện FullCalendar chưa được nạp!');
      return;
    }

    const pad = (n) => String(n).padStart(2, '0');

    this.calendar = new FullCalendar.Calendar(calendarEl, {
      initialView: 'timeGridWeek',
      headerToolbar: {
        left: 'prev title next today',
        center: '',
        right: 'timeGridDay,timeGridWeek,dayGridMonth'
      },
      locales: [
        {
          code: 'vi',
          week: { dow: 1, doy: 4 },
          buttonText: {
            prev: '‹',
            next: '›',
            today: 'Hôm nay',
            month: 'Tháng',
            week: 'Lịch tuần',
            day: 'Ngày'
          },
          allDayText: 'Cả ngày',
          moreLinkText: 'thêm',
          noEventsText: 'Không có sự kiện để hiển thị'
        }
      ],
      locale: 'vi',
      firstDay: 1, // Thứ 2 bắt đầu tuần

      // Cấu hình chia khung giờ theo yêu cầu: 1 tiếng / ô
      slotMinTime: '06:00:00',
      slotMaxTime: '24:00:00',
      slotDuration: '01:00:00',
      slotLabelInterval: '01:00:00',
      slotLabelFormat: {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      },
      scrollTime: this.currentScrollTime(),
      allDaySlot: false,
      height: '100%',

      editable: true,
      droppable: true,
      selectable: true,
      selectMirror: true,
      nowIndicator: true,
      now: () => new Date(),

      buttonText: {
        today: 'Hôm nay',
        month: 'Tháng',
        week: 'Lịch tuần',
        day: 'Ngày'
      },

      // Tùy biến thanh tiêu đề cột ngày chuẩn theo UI gốc (Thứ ở trên, số ngày to ở dưới, hôm nay có hình tròn tím)
      dayHeaderContent: (arg) => {
        const dayNames = ['CN', 'THỨ 2', 'THỨ 3', 'THỨ 4', 'THỨ 5', 'THỨ 6', 'THỨ 7'];
        const dayIndex = arg.date.getDay();
        const dayName = dayNames[dayIndex];
        const dayNum = arg.date.getDate();
        const isToday = arg.isToday;

        return {
          html: `
            <div class="fc-custom-head ${isToday ? 'is-today-wrap' : ''}">
              <div class="fc-custom-dow">${dayName}</div>
              <div class="fc-custom-dom ${isToday ? 'is-today' : ''}">${dayNum}</div>
            </div>
          `
        };
      },

      // Bấm vào ô trống để thêm sự kiện (FullCalendar v6 dateClick + select)
      dateClick: (info) => {
        const startStr = info.dateStr;
        let endStr = '';
        if (startStr.includes('T')) {
          const d = new Date(info.date);
          d.setHours(d.getHours() + 1);
          endStr = this.formatDateTimeLocal(d);
        }
        this.openCreateModal(startStr, endStr);
      },

      select: (info) => {
        this.openCreateModal(info.startStr, info.endStr);
      },

      // Bấm vào sự kiện để chỉnh sửa
      eventClick: (info) => {
        const eventId = info.event.id;
        const ev = this.events.find(e => String(e.event_id) === String(eventId));
        if (ev) {
          this.openEditModal(ev);
        }
      },

      // Kéo thả thay đổi giờ (Drag & Drop)
      eventDrop: async (info) => {
        await this.handleEventDropOrResize(info);
      },

      // Kéo thay đổi độ dài thời gian (Resize)
      eventResize: async (info) => {
        await this.handleEventDropOrResize(info);
      }
    });

    this.calendar.render();
  },

  async handleEventDropOrResize(info) {
    const eventId = info.event.id;
    const start_at = this.formatDateTimeLocal(info.event.start);
    const end_at = this.formatDateTimeLocal(info.event.end || new Date(info.event.start.getTime() + 60 * 60 * 1000));

    try {
      // Kiểm tra xung đột trước (đã fix route order trên Backend)
      const check = await api.checkConflicts(start_at, end_at, eventId);
      if (check && check.has_conflict && check.conflicts.length > 0) {
        if (window.showToast) {
          window.showToast(`Lưu ý: Sự kiện trùng giờ với ${check.conflicts.length} lịch trình khác.`, 'warning');
        }
      }

      await api.updateEvent(eventId, { start_at, end_at });
      if (window.showToast) window.showToast('Đã cập nhật thời gian sự kiện thành công.', 'success');
      await this.loadEvents();
    } catch (err) {
      if (window.showToast) window.showToast(`Cập nhật thất bại: ${err.message}`, 'error');
      info.revert();
    }
  },

  formatDateTimeLocal(date) {
    if (!date) return '';
    const d = new Date(date);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  },

  formatDateOnly(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  },

  async loadCategories() {
    const defaultCats = [
      { category_id: 1, name: 'Học tập', color: '#6366f1' },
      { category_id: 2, name: 'Làm việc', color: '#0ea5e9' },
      { category_id: 3, name: 'Sức khỏe', color: '#10b981' },
      { category_id: 4, name: 'Giải trí', color: '#f59e0b' }
    ];

    try {
      const res = await api.getCategories('EVENT');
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
    const select = document.getElementById('eventCategorySelect');
    if (select) {
      select.innerHTML = '<option value="">Khác</option>';
      this.categories.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat.category_id;
        opt.textContent = cat.name;
        select.appendChild(opt);
      });
    }

    // Đồng bộ dropdown lọc danh mục trên Topbar (gộp cả danh mục Event + Task)
    if (window.app?.refreshGlobalCategoryFilter) {
      window.app.refreshGlobalCategoryFilter();
    } else {
      const filterSelect = document.getElementById('globalCategoryFilter');
      if (filterSelect) {
        const prev = filterSelect.value;
        filterSelect.innerHTML = '<option value="">Tất cả danh mục</option><option value="__NONE__">Khác</option>';
        this.categories.forEach(cat => {
          const opt = document.createElement('option');
          opt.value = String(cat.category_id);
          opt.textContent = cat.name;
          filterSelect.appendChild(opt);
        });
        filterSelect.value = prev;
      }
    }
  },

  getFilteredEvents() {
    const norm = (s) => window.normalizeSearchText
      ? window.normalizeSearchText(s)
      : String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase().trim();

    const keyword = norm(document.getElementById('globalSearchInput')?.value || '');
    const catFilter = document.getElementById('globalCategoryFilter')?.value || '';
    const catLookup = new Map((this.categories || []).map(c => [String(c.category_id), c.name]));

    return (this.events || []).filter(e => {
      if (keyword) {
        const catName = e.category_name || catLookup.get(String(e.category_id || '')) || '';
        const hay = norm(`${e.title || ''} ${e.description || ''} ${e.location || ''} ${catName}`);
        if (!hay.includes(keyword)) return false;
      }
      if (catFilter === '__NONE__') {
        if (e.category_id) return false;
      } else if (catFilter) {
        if (String(e.category_id || '') !== catFilter) return false;
      }
      return true;
    });
  },

  renderFilteredCalendarEvents() {
    if (!this.calendar) return;
    this.calendar.removeAllEvents();
    const sources = this.calendar.getEventSources();
    sources.forEach(src => src.remove());

    const filtered = this.getFilteredEvents();

    const fcEvents = filtered.map(e => {
      let start = e.start_at ? e.start_at.replace(' ', 'T').replace('.000Z', '') : '';
      let end = e.end_at ? e.end_at.replace(' ', 'T').replace('.000Z', '') : '';
      return {
        id: String(e.event_id),
        title: e.title,
        start: start,
        end: end,
        allDay: false,
        backgroundColor: e.category_color || '#7c3aed',
        borderColor: e.category_color || '#7c3aed',
        textColor: '#ffffff',
        extendedProps: {
          description: e.description,
          priority: e.priority,
          status: e.status
        }
      };
    });

    this.calendar.addEventSource(fcEvents);
  },

  async loadEvents() {
    if (!this.calendar) return;
    try {
      const res = await api.getEvents();
      this.events = res.data || [];
      this.renderFilteredCalendarEvents();
      this.updateLiveCountdown();
      this.calendar.refetchEvents();
    } catch (err) {
      console.error('Lỗi tải sự kiện:', err.message);
    }
  },

  bindEvents() {
    // Form tạo/sửa sự kiện
    const form = document.getElementById('eventForm');
    if (form) {
      form.addEventListener('submit', (e) => this.handleSubmit(e));
    }

    // Nút đóng modal sự kiện
    const closeBtn = document.getElementById('closeEventModal');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => this.closeModal());
    }

    // Nút Huỷ trong footer modal
    const cancelBtn = document.getElementById('cancelEventModalBtn');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => this.closeModal());
    }

    // Đóng khi click ngoài backdrop modal sự kiện
    const eventModal = document.getElementById('eventModal');
    if (eventModal) {
      eventModal.addEventListener('click', (e) => {
        if (e.target === eventModal) this.closeModal();
      });
    }

    // Nút xóa sự kiện
    const deleteBtn = document.getElementById('deleteEventBtn');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => this.handleDelete());
    }

    // Nút "⚡ Bây giờ"
    const nowBtn = document.getElementById('eventBtnNow');
    if (nowBtn) {
      nowBtn.addEventListener('click', () => {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const startVal = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
        const endHour = (now.getHours() + 1) % 24;
        const endVal = `${pad(endHour)}:${pad(now.getMinutes())}`;

        const startInput = document.getElementById('eventStartTimeInput');
        const endInput = document.getElementById('eventEndTimeInput');
        if (startInput) startInput.value = startVal;
        if (endInput) endInput.value = endVal;
      });
    }

    // Các nút chọn ngày trong tuần (Thứ 2 .. CN)
    const pillsContainer = document.getElementById('weekdayPillsContainer');
    if (pillsContainer) {
      pillsContainer.addEventListener('click', (e) => {
        const btn = e.target.closest('.weekday-pill');
        if (!btn) return;
        const targetDay = Number(btn.dataset.day); // 0=CN, 1=T2, ...
        this.selectWeekday(targetDay);
      });
    }

    // Nút xuất lịch ICS
    const exportIcsBtn = document.getElementById('exportIcsBtn');
    if (exportIcsBtn) {
      exportIcsBtn.addEventListener('click', () => this.handleExportIcs());
    }

    // Nút gợi ý khung giờ trống
    const freeSlotsBtn = document.getElementById('freeSlotsBtn');
    if (freeSlotsBtn) {
      freeSlotsBtn.addEventListener('click', () => this.handleFreeSlots());
    }

    // Modal gợi ý khung giờ trống
    const closeFreeSlotsModal = document.getElementById('closeFreeSlotsModal');
    if (closeFreeSlotsModal) {
      closeFreeSlotsModal.addEventListener('click', () => this.closeFreeSlotsModal());
    }
    const dismissFreeSlotsBtn = document.getElementById('dismissFreeSlotsBtn');
    if (dismissFreeSlotsBtn) {
      dismissFreeSlotsBtn.addEventListener('click', () => this.closeFreeSlotsModal());
    }
    const freeSlotsModal = document.getElementById('freeSlotsModal');
    if (freeSlotsModal) {
      freeSlotsModal.addEventListener('click', (e) => {
        if (e.target === freeSlotsModal) this.closeFreeSlotsModal();
      });
    }
    const freeSlotsSearchBtn = document.getElementById('freeSlotsSearchBtn');
    if (freeSlotsSearchBtn) {
      freeSlotsSearchBtn.addEventListener('click', () => this.executeFreeSlotsSearch());
    }

    // Modal Quản lý Danh mục
    const openCategoriesBtn = document.getElementById('openCategoriesBtn');
    if (openCategoriesBtn) {
      openCategoriesBtn.addEventListener('click', () => this.openCategoriesModal());
    }
    const closeCategoriesModal = document.getElementById('closeCategoriesModal');
    if (closeCategoriesModal) {
      closeCategoriesModal.addEventListener('click', () => this.closeCategoriesModal());
    }
    const categoriesModal = document.getElementById('categoriesModal');
    if (categoriesModal) {
      categoriesModal.addEventListener('click', (e) => {
        if (e.target === categoriesModal) this.closeCategoriesModal();
      });
    }
    const categoryForm = document.getElementById('categoryForm');
    if (categoryForm) {
      categoryForm.addEventListener('submit', (e) => this.handleCategorySubmit(e));
    }
    const catCancelEditBtn = document.getElementById('catCancelEditBtn');
    if (catCancelEditBtn) {
      catCancelEditBtn.addEventListener('click', () => this.resetCategoryForm());
    }

    // Modal Danh sách Nhắc nhở
    const openRemindersBtn = document.getElementById('openRemindersBtn');
    if (openRemindersBtn) {
      openRemindersBtn.addEventListener('click', () => this.openRemindersModal());
    }
    const closeRemindersModal = document.getElementById('closeRemindersModal');
    if (closeRemindersModal) {
      closeRemindersModal.addEventListener('click', () => this.closeRemindersModal());
    }
    const dismissRemindersBtn = document.getElementById('dismissRemindersBtn');
    if (dismissRemindersBtn) {
      dismissRemindersBtn.addEventListener('click', () => this.closeRemindersModal());
    }
    const remindersModal = document.getElementById('remindersModal');
    if (remindersModal) {
      remindersModal.addEventListener('click', (e) => {
        if (e.target === remindersModal) this.closeRemindersModal();
      });
    }
  },

  selectWeekday(targetDay) {
    const d = new Date(this.currentModalDate);
    // Tính ngày thứ 2 đầu tuần (Thứ 2 = 1)
    const currentDayOfWeek = d.getDay(); // 0..6
    const diffToMonday = (currentDayOfWeek + 6) % 7;
    const monday = new Date(d);
    monday.setDate(d.getDate() - diffToMonday);

    // Tính ngày tương ứng với targetDay (1=T2..6=T7, 0=CN)
    const offset = targetDay === 0 ? 6 : targetDay - 1;
    const newTargetDate = new Date(monday);
    newTargetDate.setDate(monday.getDate() + offset);

    this.currentModalDate = newTargetDate;
    this.updateModalDateUI();
  },

  updateModalDateUI() {
    const d = this.currentModalDate;
    const pad = (n) => String(n).padStart(2, '0');

    // Cập nhật Subtitle: 📅 18/11/2026
    const subEl = document.getElementById('eventModalSubtitle');
    if (subEl) {
      subEl.textContent = `📅 ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    }

    // Cập nhật tuần: · tuần 16/11 – 22/11
    const weekEl = document.getElementById('eventWeekRangeText');
    if (weekEl) {
      const diffToMonday = (d.getDay() + 6) % 7;
      const monday = new Date(d);
      monday.setDate(d.getDate() - diffToMonday);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      weekEl.textContent = `· tuần ${pad(monday.getDate())}/${pad(monday.getMonth() + 1)} – ${pad(sunday.getDate())}/${pad(sunday.getMonth() + 1)}`;
    }

    // Active pill tương ứng
    const currentDay = d.getDay();
    document.querySelectorAll('.weekday-pill').forEach(btn => {
      if (Number(btn.dataset.day) === currentDay) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
  },

  openCreateModal(startStr = '', endStr = '') {
    this.selectedEvent = null;
    const modal = document.getElementById('eventModal');
    const modalTitle = document.getElementById('eventModalTitle');
    const deleteBtn = document.getElementById('deleteEventBtn');

    if (!modal) return;
    modal.classList.add('active');
    if (modalTitle) modalTitle.textContent = 'Thêm hoạt động';
    if (deleteBtn) deleteBtn.classList.add('hidden');

    const form = document.getElementById('eventForm');
    if (form) form.reset();

    // Xác định ngày đang chọn
    if (startStr) {
      this.currentModalDate = new Date(startStr);
    } else {
      this.currentModalDate = new Date();
    }
    this.updateModalDateUI();

    // Điền giờ bắt đầu và kết thúc
    const startInput = document.getElementById('eventStartTimeInput');
    const endInput = document.getElementById('eventEndTimeInput');

    const pad = (n) => String(n).padStart(2, '0');
    const extractTime = (str) => {
      if (!str) return '';
      if (str.includes('T')) return str.split('T')[1].slice(0, 5);
      if (str.includes(' ')) return str.split(' ')[1].slice(0, 5);
      if (/^\d{2}:\d{2}/.test(str)) return str.slice(0, 5);
      return '';
    };

    const startTimePart = extractTime(startStr);
    if (startTimePart && startInput) {
      startInput.value = startTimePart;
    } else if (startInput) {
      const now = new Date();
      startInput.value = `${pad(now.getHours())}:00`;
    }

    const endTimePart = extractTime(endStr);
    if (endTimePart && endInput) {
      endInput.value = endTimePart;
    } else if (endInput) {
      const now = new Date();
      const nextH = (now.getHours() + 1) % 24;
      endInput.value = `${pad(nextH)}:00`;
    }

    // Mặc định chọn "Khác" (category_id = null)
    const catSelect = document.getElementById('eventCategorySelect');
    if (catSelect) {
      catSelect.value = '';
    }

    const remSelect = document.getElementById('eventReminderSelect');
    if (remSelect) remSelect.value = '';
    this._currentEventReminder = null;
  },

  openEditModal(ev) {
    this.selectedEvent = ev;
    const modal = document.getElementById('eventModal');
    const modalTitle = document.getElementById('eventModalTitle');
    const deleteBtn = document.getElementById('deleteEventBtn');

    if (!modal) return;
    modal.classList.add('active');
    if (modalTitle) modalTitle.textContent = 'Chỉnh sửa hoạt động';
    if (deleteBtn) deleteBtn.classList.remove('hidden');

    document.getElementById('eventTitleInput').value = ev.title || '';
    document.getElementById('eventDescInput').value = ev.description || '';
    document.getElementById('eventPrioritySelect').value = ev.priority || 'MEDIUM';
    document.getElementById('eventCategorySelect').value = ev.category_id || '';

    if (ev.start_at) {
      this.currentModalDate = new Date(ev.start_at.replace(' ', 'T'));
    }
    this.updateModalDateUI();

    const startInput = document.getElementById('eventStartTimeInput');
    const endInput = document.getElementById('eventEndTimeInput');

    if (startInput && ev.start_at) {
      const timePart = ev.start_at.includes(' ') ? ev.start_at.split(' ')[1].slice(0, 5) : ev.start_at.slice(11, 16);
      startInput.value = timePart;
    }
    if (endInput && ev.end_at) {
      const timePart = ev.end_at.includes(' ') ? ev.end_at.split(' ')[1].slice(0, 5) : ev.end_at.slice(11, 16);
      endInput.value = timePart;
    }

    // Tải nhắc nhở hiện tại của sự kiện (nếu có)
    const remSelect = document.getElementById('eventReminderSelect');
    this._currentEventReminder = null;
    if (remSelect) {
      remSelect.value = '';
      api.getReminders().then(res => {
        const found = (res?.data || []).find(r => Number(r.event_id) === Number(ev.event_id));
        if (found) {
          this._currentEventReminder = found;
          remSelect.value = String(found.remind_before);
        }
      }).catch(() => {});
    }
  },

  closeModal() {
    const modal = document.getElementById('eventModal');
    if (modal) modal.classList.remove('active');
    this.selectedEvent = null;
  },

  async handleSubmit(e) {
    e.preventDefault();
    const title = document.getElementById('eventTitleInput')?.value.trim();
    const description = document.getElementById('eventDescInput')?.value.trim();
    const startTime = document.getElementById('eventStartTimeInput')?.value;
    const endTime = document.getElementById('eventEndTimeInput')?.value;
    const priority = document.getElementById('eventPrioritySelect')?.value || 'MEDIUM';
    const status = this.selectedEvent
      ? (this.selectedEvent.status || 'SCHEDULED')
      : 'SCHEDULED';
    const category_id = document.getElementById('eventCategorySelect')?.value || null;

    if (!title || !startTime || !endTime) {
      if (window.showToast) window.showToast('Vui lòng điền đầy đủ tiêu đề, giờ bắt đầu và kết thúc!', 'error');
      return;
    }

    const dateStr = this.formatDateOnly(this.currentModalDate);
    const start_at = `${dateStr} ${startTime}:00`;
    let end_at = `${dateStr} ${endTime}:00`;

    // Nếu giờ kết thúc nhỏ hơn hoặc bằng giờ bắt đầu, tự tính sang ngày hôm sau
    if (new Date(end_at) <= new Date(start_at)) {
      const nextDay = new Date(this.currentModalDate);
      nextDay.setDate(nextDay.getDate() + 1);
      end_at = `${this.formatDateOnly(nextDay)} ${endTime}:00`;
    }

    const payload = {
      title,
      description: description || null,
      start_at,
      end_at,
      priority,
      status,
      category_id: category_id ? Number(category_id) : null
    };

    try {
      let savedEventId = this.selectedEvent ? this.selectedEvent.event_id : null;

      if (this.selectedEvent) {
        // Cập nhật
        const res = await api.updateEvent(this.selectedEvent.event_id, payload);
        if (res.warning && window.showToast) {
          window.showToast(res.warning, 'warning');
        } else if (window.showToast) {
          window.showToast('Cập nhật hoạt động thành công!', 'success');
        }
      } else {
        // Tạo mới
        const res = await api.createEvent(payload);
        savedEventId = res?.data?.event_id || null;
        if (res.warning && window.showToast) {
          window.showToast(res.warning, 'warning');
        } else if (window.showToast) {
          window.showToast('Tạo hoạt động mới thành công!', 'success');
        }
      }

      // Đồng bộ nhắc nhở nếu có chọn
      const remindVal = document.getElementById('eventReminderSelect')?.value;
      if (savedEventId) {
        await this.syncReminder({ event_id: Number(savedEventId) }, remindVal, this._currentEventReminder);
      }

      this.closeModal();
      await this.loadEvents();
      if (this.calendar) {
        this.calendar.refetchEvents();
      }
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    }
  },

  async handleDelete() {
    if (!this.selectedEvent) return;
    if (!confirm(`Bạn có chắc muốn xóa hoạt động "${this.selectedEvent.title}" không?`)) return;

    try {
      await api.deleteEvent(this.selectedEvent.event_id);
      if (window.showToast) window.showToast('Đã xóa hoạt động thành công.', 'success');
      this.closeModal();
      await this.loadEvents();
      if (this.calendar) {
        this.calendar.refetchEvents();
      }
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    }
  },

  async handleExportIcs() {
    try {
      const icsText = await api.exportIcs();
      if (!icsText || typeof icsText !== 'string') {
        throw new Error('Dữ liệu lịch không hợp lệ hoặc bạn chưa có sự kiện nào.');
      }
      const blob = new Blob([icsText], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.style.display = 'none';
      a.href = url;
      a.download = 'timeflow-calendar.ics';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 100);
      if (window.showToast) window.showToast('Đã xuất file lịch .ics thành công!', 'success');
    } catch (err) {
      if (window.showToast) window.showToast(`Lỗi xuất lịch: ${err.message}`, 'error');
    }
  },

  currentScrollTime() {
    const now = new Date();
    const hour = Math.min(22, Math.max(6, now.getHours() - 2));
    return `${String(hour).padStart(2, '0')}:00:00`;
  },

  viewedDate() {
    const now = new Date();
    if (!this.calendar || !this.calendar.view) return now;
    const { activeStart, activeEnd } = this.calendar.view;
    if (now >= activeStart && now < activeEnd) return now;
    return this.calendar.getDate();
  },

  handleFreeSlots() {
    if (!api.getToken()) {
      if (window.showToast) window.showToast('Vui lòng đăng nhập để tìm giờ trống.', 'error');
      return;
    }

    const modal = document.getElementById('freeSlotsModal');
    if (!modal) return;

    const dateInput = document.getElementById('freeSlotsDateInput');
    const durationSelect = document.getElementById('freeSlotsDurationSelect');
    if (dateInput) {
      dateInput.value = this.formatDateOnly(this.viewedDate());
    }
    if (durationSelect && !durationSelect.value) {
      durationSelect.value = '60';
    }

    modal.classList.add('active');
    this.executeFreeSlotsSearch();
  },

  closeFreeSlotsModal() {
    const modal = document.getElementById('freeSlotsModal');
    if (modal) modal.classList.remove('active');
  },

  async executeFreeSlotsSearch() {
    const dateInput = document.getElementById('freeSlotsDateInput');
    const durationSelect = document.getElementById('freeSlotsDurationSelect');
    const loadingEl = document.getElementById('freeSlotsLoading');
    const emptyEl = document.getElementById('freeSlotsEmpty');
    const listEl = document.getElementById('freeSlotsList');

    if (!dateInput || !listEl) return;
    const targetDate = dateInput.value || this.formatDateOnly(this.viewedDate());
    const duration = parseInt(durationSelect?.value || '60', 10);

    loadingEl?.classList.remove('hidden');
    emptyEl?.classList.add('hidden');
    listEl.innerHTML = '';

    try {
      const res = await api.getFreeSlots(targetDate, duration);
      const slots = res.data || [];
      loadingEl?.classList.add('hidden');

      if (slots.length === 0) {
        emptyEl?.classList.remove('hidden');
        return;
      }

      const hhmm = (value) => {
        const match = String(value || '').match(/(\d{2}):(\d{2})/);
        return match ? `${match[1]}:${match[2]}` : String(value || '');
      };

      const summary = document.createElement('div');
      summary.style.cssText = 'font-size:12px; font-weight:600; color:var(--muted); margin-bottom:2px;';
      summary.textContent = `Tìm thấy ${slots.length} khung giờ trống (${duration} phút/khung):`;
      listEl.appendChild(summary);

      slots.forEach(slot => {
        const startH = hhmm(slot.start);
        const endH = hhmm(slot.end);
        const item = document.createElement('div');
        item.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px 14px; background:var(--surface2); border:1px solid var(--border); border-radius:12px; transition:all 0.15s ease;';
        item.innerHTML = `
          <div>
            <div style="font-weight:700; font-size:13.5px; color:var(--text);">🕒 ${startH} – ${endH}</div>
            <div style="font-size:11.5px; color:var(--muted); margin-top:2px;">Thời lượng: ${slot.duration_minutes} phút</div>
          </div>
          <button type="button" class="btn-time-action" style="padding:6px 14px; font-size:12px; border-radius:8px; cursor:pointer;">
            ➕ Chọn giờ này
          </button>
        `;

        item.querySelector('button').addEventListener('click', () => {
          this.closeFreeSlotsModal();
          this.openCreateModal(`${targetDate} ${startH}:00`, `${targetDate} ${endH}:00`);
        });

        listEl.appendChild(item);
      });
    } catch (err) {
      loadingEl?.classList.add('hidden');
      if (window.showToast) window.showToast(err.message, 'error');
    }
  },

  async syncReminder(targetObj, remindVal, existingReminder) {
    try {
      const nextMins = remindVal ? Number(remindVal) : null;
      if (!nextMins) {
        if (existingReminder) {
          await api.deleteReminder(existingReminder.reminder_id);
        }
        return;
      }
      if (existingReminder && Number(existingReminder.remind_before) === nextMins) {
        return;
      }
      if (existingReminder) {
        await api.deleteReminder(existingReminder.reminder_id);
      }
      await api.createReminder({ ...targetObj, remind_before: nextMins });
    } catch (err) {
      console.warn('Đồng bộ nhắc nhở:', err.message);
    }
  },

  // --- QUẢN LÝ DANH MỤC ---
  openCategoriesModal() {
    if (!api.getToken()) {
      if (window.showToast) window.showToast('Vui lòng đăng nhập để quản lý danh mục.', 'error');
      return;
    }
    const modal = document.getElementById('categoriesModal');
    if (!modal) return;
    this.resetCategoryForm();
    modal.classList.add('active');
    this.loadAllCategoriesManage();
  },

  closeCategoriesModal() {
    const modal = document.getElementById('categoriesModal');
    if (modal) modal.classList.remove('active');
    this.resetCategoryForm();
  },

  resetCategoryForm() {
    const form = document.getElementById('categoryForm');
    if (form) form.reset();
    const editId = document.getElementById('catEditId');
    if (editId) editId.value = '';
    const typeSelect = document.getElementById('catTypeSelect');
    if (typeSelect) typeSelect.disabled = false;
    const submitBtn = document.getElementById('catSubmitBtn');
    if (submitBtn) submitBtn.textContent = '➕ Thêm danh mục';
    document.getElementById('catCancelEditBtn')?.classList.add('hidden');
  },

  async loadAllCategoriesManage() {
    const listEl = document.getElementById('categoriesList');
    if (!listEl) return;
    listEl.innerHTML = '<div style="text-align:center;color:var(--muted);padding:12px;">Đang tải...</div>';

    try {
      const res = await api.getCategories();
      const cats = res?.data || [];
      listEl.innerHTML = '';

      if (cats.length === 0) {
        listEl.innerHTML = '<div style="text-align:center;color:var(--muted);padding:12px;">Chưa có danh mục nào.</div>';
        return;
      }

      cats.forEach(cat => {
        const item = document.createElement('div');
        item.className = 'manage-list-item';
        const typeLabel = cat.category_type === 'TASK' ? 'Ghi chú' : 'Lịch';
        item.innerHTML = `
          <div class="manage-item-info">
            <span class="cat-color-dot" style="background:${cat.color || '#6366f1'}"></span>
            <div style="min-width:0;">
              <div class="manage-item-title">${this.escapeHtml(cat.name)}</div>
              <div class="manage-item-sub">${typeLabel}${cat.is_default ? ' · Mặc định' : ''}</div>
            </div>
          </div>
          <div class="manage-item-actions">
            <button type="button" class="btn-icon-mini edit-cat-btn" title="Sửa">✏️</button>
            <button type="button" class="btn-icon-mini danger del-cat-btn" title="Xóa">🗑️</button>
          </div>
        `;

        item.querySelector('.edit-cat-btn').addEventListener('click', () => {
          document.getElementById('catEditId').value = cat.category_id;
          document.getElementById('catNameInput').value = cat.name;
          document.getElementById('catColorInput').value = cat.color || '#6366f1';
          const typeSelect = document.getElementById('catTypeSelect');
          if (typeSelect) {
            typeSelect.value = cat.category_type || 'EVENT';
            typeSelect.disabled = true;
          }
          document.getElementById('catSubmitBtn').textContent = '💾 Lưu thay đổi';
          document.getElementById('catCancelEditBtn')?.classList.remove('hidden');
        });

        item.querySelector('.del-cat-btn').addEventListener('click', async () => {
          if (!confirm(`Xóa danh mục "${cat.name}"?`)) return;
          try {
            await api.deleteCategory(cat.category_id);
            if (window.showToast) window.showToast('Đã xóa danh mục.', 'success');
            await this.loadAllCategoriesManage();
            await this.loadCategories();
            if (window.tasksModule) await window.tasksModule.loadCategories();
          } catch (err) {
            if (window.showToast) window.showToast(err.message, 'error');
          }
        });

        listEl.appendChild(item);
      });
    } catch (err) {
      listEl.innerHTML = `<div style="color:#ef4444;padding:12px;">${this.escapeHtml(err.message)}</div>`;
    }
  },

  async handleCategorySubmit(e) {
    e.preventDefault();
    const editId = document.getElementById('catEditId')?.value;
    const name = document.getElementById('catNameInput')?.value.trim();
    const category_type = document.getElementById('catTypeSelect')?.value || 'EVENT';
    const color = document.getElementById('catColorInput')?.value || '#6366f1';

    if (!name) {
      if (window.showToast) window.showToast('Vui lòng nhập tên danh mục!', 'error');
      return;
    }

    try {
      if (editId) {
        await api.updateCategory(editId, { name, color });
        if (window.showToast) window.showToast('Cập nhật danh mục thành công!', 'success');
      } else {
        await api.createCategory({ name, category_type, color });
        if (window.showToast) window.showToast('Thêm danh mục thành công!', 'success');
      }
      this.resetCategoryForm();
      await this.loadAllCategoriesManage();
      await this.loadCategories();
      if (window.tasksModule) await window.tasksModule.loadCategories();
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    }
  },

  // --- QUẢN LÝ NHẮC NHỞ ---
  openRemindersModal() {
    if (!api.getToken()) {
      if (window.showToast) window.showToast('Vui lòng đăng nhập để xem nhắc nhở.', 'error');
      return;
    }
    const modal = document.getElementById('remindersModal');
    if (!modal) return;
    modal.classList.add('active');
    this.loadRemindersList();
  },

  closeRemindersModal() {
    const modal = document.getElementById('remindersModal');
    if (modal) modal.classList.remove('active');
  },

  async loadRemindersList() {
    const listEl = document.getElementById('remindersList');
    if (!listEl) return;
    listEl.innerHTML = '<div style="text-align:center;color:var(--muted);padding:12px;">Đang tải...</div>';

    try {
      const res = await api.getReminders();
      const items = res?.data || [];
      listEl.innerHTML = '';

      if (items.length === 0) {
        listEl.innerHTML = '<div style="text-align:center;color:var(--muted);padding:16px;">Bạn chưa đặt nhắc nhở nào. Hãy chọn "⏰ Nhắc trước" khi tạo/sửa sự kiện hoặc ghi chú!</div>';
        return;
      }

      const formatMins = (m) => {
        if (Number(m) === 1440) return '1 ngày';
        if (Number(m) === 60) return '1 tiếng';
        return `${m} phút`;
      };

      items.forEach(r => {
        const isEvent = Boolean(r.event_id);
        const title = isEvent ? (r.event_title || `Sự kiện #${r.event_id}`) : (r.task_title || `Ghi chú #${r.task_id}`);
        const targetTime = isEvent ? r.event_start_at : r.task_due_at;
        const badge = isEvent ? '📅 Sự kiện' : '📝 Ghi chú';

        const row = document.createElement('div');
        row.className = 'manage-list-item';
        row.innerHTML = `
          <div class="manage-item-info">
            <div style="min-width:0;">
              <div class="manage-item-title">${badge}: ${this.escapeHtml(title)}</div>
              <div class="manage-item-sub">⏰ Nhắc trước ${formatMins(r.remind_before)}${targetTime ? ` · Lúc ${String(targetTime).slice(0, 16)}` : ''}</div>
            </div>
          </div>
          <div class="manage-item-actions">
            <button type="button" class="btn-icon-mini danger del-rem-btn" title="Xóa nhắc nhở">🗑️</button>
          </div>
        `;

        row.querySelector('.del-rem-btn').addEventListener('click', async () => {
          try {
            await api.deleteReminder(r.reminder_id);
            if (window.showToast) window.showToast('Đã xóa nhắc nhở.', 'success');
            await this.loadRemindersList();
          } catch (err) {
            if (window.showToast) window.showToast(err.message, 'error');
          }
        });

        listEl.appendChild(row);
      });
    } catch (err) {
      listEl.innerHTML = `<div style="color:#ef4444;padding:12px;">${this.escapeHtml(err.message)}</div>`;
    }
  },

  escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  }
};

window.calendarModule = calendarModule;
