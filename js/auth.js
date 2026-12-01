/**
 * js/auth.js
 * Quản lý trạng thái đăng nhập, đăng ký, modal auth, hồ sơ cá nhân
 */
const auth = {
  init() {
    this.bindEvents();
    this.checkSession();
  },

  bindEvents() {
    // Nút mở modal Auth
    const openLoginBtn = document.getElementById('openLoginBtn');
    if (openLoginBtn) {
      openLoginBtn.addEventListener('click', () => this.showModal('login'));
    }

    // Đóng modal Auth
    const closeAuthModal = document.getElementById('closeAuthModal');
    if (closeAuthModal) {
      closeAuthModal.addEventListener('click', () => this.hideModal());
    }

    // Đóng modal khi click ra vùng nền mờ bên ngoài
    const authModal = document.getElementById('authModal');
    if (authModal) {
      authModal.addEventListener('click', (e) => {
        if (e.target === authModal) this.hideModal();
      });
    }

    // Chuyển tab Đăng nhập / Đăng ký
    const switchRegister = document.getElementById('switchToRegister');
    if (switchRegister) {
      switchRegister.addEventListener('click', (e) => {
        e.preventDefault();
        this.showModal('register');
      });
    }

    const switchLogin = document.getElementById('switchToLogin');
    if (switchLogin) {
      switchLogin.addEventListener('click', (e) => {
        e.preventDefault();
        this.showModal('login');
      });
    }

    // Submit form đăng nhập
    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', (e) => this.handleLogin(e));
    }

    // Submit form đăng ký
    const registerForm = document.getElementById('registerForm');
    if (registerForm) {
      registerForm.addEventListener('submit', (e) => this.handleRegister(e));
    }

    // Bấm vào khung avatar & tên để mở Modal Quản lý tài khoản (Hồ sơ, Đổi mật khẩu, Đăng xuất)
    const userProfileBox = document.getElementById('userProfile');
    if (userProfileBox) {
      userProfileBox.addEventListener('click', () => this.openProfileModal());
      userProfileBox.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.openProfileModal();
        }
      });
    }

    // Nút đăng xuất (nằm bên trong Modal Hồ sơ)
    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => this.logout());
    }
    const closeProfileModal = document.getElementById('closeProfileModal');
    if (closeProfileModal) {
      closeProfileModal.addEventListener('click', () => this.closeProfileModal());
    }
    const cancelProfileBtn = document.getElementById('cancelProfileBtn');
    if (cancelProfileBtn) {
      cancelProfileBtn.addEventListener('click', () => this.closeProfileModal());
    }
    const cancelPasswordBtn = document.getElementById('cancelPasswordBtn');
    if (cancelPasswordBtn) {
      cancelPasswordBtn.addEventListener('click', () => this.closeProfileModal());
    }
    const profileModal = document.getElementById('profileModal');
    if (profileModal) {
      profileModal.addEventListener('click', (e) => {
        if (e.target === profileModal) this.closeProfileModal();
      });
    }
    document.querySelectorAll('[data-profile-tab]').forEach(tabBtn => {
      tabBtn.addEventListener('click', () => {
        this.switchProfileTab(tabBtn.getAttribute('data-profile-tab'));
      });
    });
    const profileInfoForm = document.getElementById('profileInfoForm');
    if (profileInfoForm) {
      profileInfoForm.addEventListener('submit', (e) => this.handleUpdateProfile(e));
    }
    const pickAvatarBtn = document.getElementById('pickAvatarBtn');
    const avatarFileInput = document.getElementById('profileAvatarFileInput');
    if (pickAvatarBtn && avatarFileInput) {
      pickAvatarBtn.addEventListener('click', () => avatarFileInput.click());
      avatarFileInput.addEventListener('change', (e) => this.handleAvatarFileSelect(e));
    }
    const removeAvatarBtn = document.getElementById('removeAvatarBtn');
    if (removeAvatarBtn) {
      removeAvatarBtn.addEventListener('click', () => {
        this._pendingAvatarDataUrl = null;
        const hiddenInput = document.getElementById('profileAvatarInput');
        if (hiddenInput) hiddenInput.value = '';
        this.renderProfileAvatarPreview(null);
      });
    }
    const profilePasswordForm = document.getElementById('profilePasswordForm');
    if (profilePasswordForm) {
      profilePasswordForm.addEventListener('submit', (e) => this.handleChangePassword(e));
    }

    // Lắng nghe sự kiện token hết hạn
    window.addEventListener('auth:expired', () => {
      this.updateUI(null);
      this.showModal('login');
      if (window.showToast) window.showToast('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.', 'warning');
    });
  },

  checkSession() {
    const user = api.getCurrentUser();
    const token = api.getToken();
    if (user && token) {
      this.updateUI(user);
    } else {
      this.updateUI(null);
    }
  },

  showModal(view = 'login') {
    const modal = document.getElementById('authModal');
    if (!modal) return;
    modal.classList.add('active');

    const loginSection = document.getElementById('loginSection');
    const registerSection = document.getElementById('registerSection');

    if (view === 'login') {
      loginSection?.classList.remove('hidden');
      registerSection?.classList.add('hidden');
    } else {
      loginSection?.classList.add('hidden');
      registerSection?.classList.remove('hidden');
    }
  },

  hideModal() {
    const modal = document.getElementById('authModal');
    if (modal) modal.classList.remove('active');
  },

  async handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('loginEmail')?.value.trim();
    const password = document.getElementById('loginPassword')?.value;
    const btn = document.getElementById('loginSubmitBtn');

    if (!email || !password) {
      if (window.showToast) window.showToast('Vui lòng nhập email và mật khẩu!', 'error');
      return;
    }

    try {
      if (btn) btn.disabled = true;
      const res = await api.login({ email, password });
      api.setToken(res.token);
      api.setCurrentUser(res.user);

      this.updateUI(res.user);
      document.getElementById('loginForm')?.reset();
      this.hideModal();
      if (window.showToast) window.showToast(`Chào mừng ${res.user.name || 'bạn'} quay trở lại!`, 'success');

      // Tải lại dữ liệu cho các view
      window.dispatchEvent(new CustomEvent('auth:loginSuccess', { detail: res.user }));
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  async handleRegister(e) {
    e.preventDefault();
    const name = document.getElementById('regName')?.value.trim();
    const email = document.getElementById('regEmail')?.value.trim();
    const password = document.getElementById('regPassword')?.value;
    const btn = document.getElementById('regSubmitBtn');

    if (!name || !email || !password) {
      if (window.showToast) window.showToast('Vui lòng điền đầy đủ thông tin!', 'error');
      return;
    }

    try {
      if (btn) btn.disabled = true;
      await api.register({ name, email, password });

      // Không tự động đăng nhập luôn — chuyển sang form Đăng nhập để người dùng tự đăng nhập
      document.getElementById('registerForm')?.reset();
      const loginEmailEl = document.getElementById('loginEmail');
      const loginPassEl = document.getElementById('loginPassword');
      if (loginEmailEl) loginEmailEl.value = email;
      if (loginPassEl) loginPassEl.value = '';

      this.showModal('login');
      setTimeout(() => loginPassEl?.focus(), 50);

      if (window.showToast) {
        window.showToast('Đăng ký thành công! Vui lòng đăng nhập để tiếp tục.', 'success');
      }
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  clearAuthForms() {
    document.getElementById('loginForm')?.reset();
    document.getElementById('registerForm')?.reset();
    document.getElementById('profileInfoForm')?.reset();
    document.getElementById('profilePasswordForm')?.reset();

    [
      'loginEmail', 'loginPassword',
      'regName', 'regEmail', 'regPassword',
      'profileEmailInput', 'profileNameInput', 'profileAvatarInput',
      'currentPasswordInput', 'newPasswordInput', 'confirmPasswordInput'
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    this.renderProfileAvatarPreview(null);
  },

  logout() {
    this.closeProfileModal();
    this.clearAuthForms();
    api.setToken(null);
    api.setCurrentUser(null);
    this.updateUI(null);
    if (window.showToast) window.showToast('Đã đăng xuất tài khoản.', 'info');
    window.dispatchEvent(new CustomEvent('auth:logout'));
  },

  updateUI(user) {
    const userProfileEl = document.getElementById('userProfile');
    const guestNavEl = document.getElementById('guestNav');
    const userNameEl = document.getElementById('userNameDisplay');
    const avatarEl = document.getElementById('userAvatarDisplay');
    const adminTab = document.querySelector('[data-view="admin"]');

    if (user) {
      userProfileEl?.classList.remove('hidden');
      guestNavEl?.classList.add('hidden');
      if (userNameEl) userNameEl.textContent = user.name || user.email;
      if (avatarEl) {
        if (user.avatar_url) {
          avatarEl.innerHTML = '';
          const img = document.createElement('img');
          img.src = user.avatar_url;
          img.alt = user.name || 'Avatar';
          img.onerror = () => { avatarEl.textContent = '👤'; };
          avatarEl.appendChild(img);
        } else {
          avatarEl.textContent = '👤';
        }
      }

      // Hiển thị tab Admin nếu user có role ADMIN
      if (adminTab) {
        if (user.role === 'ADMIN') {
          adminTab.classList.remove('hidden');
        } else {
          adminTab.classList.add('hidden');
        }
      }
    } else {
      userProfileEl?.classList.add('hidden');
      guestNavEl?.classList.remove('hidden');
      adminTab?.classList.add('hidden');
      if (avatarEl) avatarEl.textContent = '👤';
    }
  },

  async openProfileModal() {
    if (!api.getToken()) return;
    const modal = document.getElementById('profileModal');
    if (!modal) return;

    this._pendingAvatarDataUrl = null;
    this.switchProfileTab('info');
    modal.classList.add('active');

    const cached = api.getCurrentUser();
    if (cached) {
      document.getElementById('profileEmailInput').value = cached.email || '';
      document.getElementById('profileNameInput').value = cached.name || '';
      document.getElementById('profileAvatarInput').value = cached.avatar_url || '';
      this.renderProfileAvatarPreview(cached.avatar_url || null);
    }

    try {
      const res = await api.getProfile();
      if (res?.data) {
        document.getElementById('profileEmailInput').value = res.data.email || '';
        document.getElementById('profileNameInput').value = res.data.name || '';
        document.getElementById('profileAvatarInput').value = res.data.avatar_url || '';
        this.renderProfileAvatarPreview(res.data.avatar_url || null);
        api.setCurrentUser({ ...(cached || {}), ...res.data });
        this.updateUI(api.getCurrentUser());
      }
    } catch (err) {
      console.warn('Không tải được hồ sơ mới nhất:', err.message);
    }
  },

  renderProfileAvatarPreview(avatarUrl) {
    const previewEl = document.getElementById('profileAvatarPreview');
    const removeBtn = document.getElementById('removeAvatarBtn');
    if (!previewEl) return;

    if (avatarUrl) {
      previewEl.innerHTML = '';
      const img = document.createElement('img');
      img.src = avatarUrl;
      img.alt = 'Avatar';
      img.onerror = () => { previewEl.textContent = '👤'; };
      previewEl.appendChild(img);
      removeBtn?.classList.remove('hidden');
    } else {
      previewEl.textContent = '👤';
      removeBtn?.classList.add('hidden');
    }
  },

  compressImageToDataUrl(file, maxSize = 256) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Tệp ảnh không hợp lệ hoặc bị hỏng.'));
        img.onload = () => {
          const side = Math.min(img.width, img.height);
          const sx = (img.width - side) / 2;
          const sy = (img.height - side) / 2;
          const target = Math.min(maxSize, side);

          const canvas = document.createElement('canvas');
          canvas.width = target;
          canvas.height = target;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, target, target);
          ctx.drawImage(img, sx, sy, side, side, 0, 0, target, target);
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  },

  async handleAvatarFileSelect(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type || !file.type.startsWith('image/')) {
      if (window.showToast) window.showToast('Vui lòng chọn tệp hình ảnh (JPG, PNG, WebP)!', 'error');
      return;
    }

    const pickBtn = document.getElementById('pickAvatarBtn');
    try {
      if (pickBtn) {
        pickBtn.disabled = true;
        pickBtn.textContent = '⏳ Đang xử lý...';
      }

      // Chỉ xem trước trong hộp thoại; chỉ lưu lên máy chủ & đổi trên Sidebar khi người dùng bấm "Lưu hồ sơ"
      const dataUrl = await this.compressImageToDataUrl(file, 256);
      this._pendingAvatarDataUrl = dataUrl;
      this.renderProfileAvatarPreview(dataUrl);
    } catch (err) {
      if (window.showToast) window.showToast(err.message || 'Không thể đọc tệp ảnh.', 'error');
    } finally {
      if (pickBtn) {
        pickBtn.disabled = false;
        pickBtn.textContent = '📷 Tải ảnh từ máy tính';
      }
    }
  },

  closeProfileModal() {
    this._pendingAvatarDataUrl = null;
    const modal = document.getElementById('profileModal');
    if (modal) modal.classList.remove('active');
    document.getElementById('profilePasswordForm')?.reset();
  },

  switchProfileTab(tab) {
    document.querySelectorAll('[data-profile-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-profile-tab') === tab);
    });
    const infoForm = document.getElementById('profileInfoForm');
    const passForm = document.getElementById('profilePasswordForm');
    if (tab === 'password') {
      infoForm?.classList.add('hidden');
      passForm?.classList.remove('hidden');
    } else {
      infoForm?.classList.remove('hidden');
      passForm?.classList.add('hidden');
    }
  },

  async handleUpdateProfile(e) {
    e.preventDefault();
    const name = document.getElementById('profileNameInput')?.value.trim();
    let avatar_url = document.getElementById('profileAvatarInput')?.value.trim() || null;
    const btn = document.getElementById('saveProfileBtn');

    if (!name) {
      if (window.showToast) window.showToast('Họ và tên không được để trống!', 'error');
      return;
    }

    try {
      if (btn) btn.disabled = true;

      // Nếu người dùng vừa chọn ảnh mà chưa upload xong -> upload trước khi lưu hồ sơ
      if (this._pendingAvatarDataUrl) {
        const upRes = await api.uploadAvatar(this._pendingAvatarDataUrl);
        if (upRes?.avatar_url) {
          avatar_url = upRes.avatar_url;
          this._pendingAvatarDataUrl = null;
          const hiddenInput = document.getElementById('profileAvatarInput');
          if (hiddenInput) hiddenInput.value = avatar_url;
        }
      }

      const res = await api.updateProfile({ name, avatar_url });
      const finalAvatar = res?.avatar_url !== undefined ? res.avatar_url : avatar_url;

      const updatedUser = { ...(api.getCurrentUser() || {}), name, avatar_url: finalAvatar };
      api.setCurrentUser(updatedUser);
      this.updateUI(updatedUser);
      this.closeProfileModal();
      if (window.showToast) window.showToast('Cập nhật hồ sơ thành công!', 'success');
    } catch (err) {
      const msg = err.status === 404
        ? 'Backend đang chạy bản cũ (chưa có API tải ảnh). Vui lòng tắt và chạy lại backend/server.js!'
        : err.message;
      if (window.showToast) window.showToast(msg, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  async handleChangePassword(e) {
    e.preventDefault();
    const current_password = document.getElementById('currentPasswordInput')?.value;
    const new_password = document.getElementById('newPasswordInput')?.value;
    const confirm_password = document.getElementById('confirmPasswordInput')?.value;
    const btn = document.getElementById('savePasswordBtn');

    if (!current_password || !new_password) {
      if (window.showToast) window.showToast('Vui lòng nhập đầy đủ thông tin!', 'error');
      return;
    }
    if (new_password.length < 6) {
      if (window.showToast) window.showToast('Mật khẩu mới phải có ít nhất 6 ký tự.', 'error');
      return;
    }
    if (new_password !== confirm_password) {
      if (window.showToast) window.showToast('Xác nhận mật khẩu mới không khớp!', 'error');
      return;
    }

    try {
      if (btn) btn.disabled = true;
      await api.changePassword({ current_password, new_password });
      this.closeProfileModal();
      if (window.showToast) window.showToast('Đổi mật khẩu thành công!', 'success');
    } catch (err) {
      if (window.showToast) window.showToast(err.message, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }
};

window.auth = auth;
