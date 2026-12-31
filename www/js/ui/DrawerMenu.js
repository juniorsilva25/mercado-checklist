const SVG_NS = 'http://www.w3.org/2000/svg';
const APP_VERSION = 'Versão 2.8.0';

/**
 * Cria um ícone SVG vetorial via DOM API (sem innerHTML).
 * @param {string[]} paths
 * @returns {SVGSVGElement}
 */
function createSvgIcon(paths) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  paths.forEach((d) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  });

  return svg;
}

const ICONS = Object.freeze({
  dashboard: ['M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M9 22V12h6v10'],
  checklist: ['M9 11l3 3L22 4', 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'],
  lists: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  shared: ['M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2', 'M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M23 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  permissions: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
  budget: ['M12 1v22', 'M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'],
  compare: ['M12 3v18', 'M3 7h18', 'M6 7l-3 7h6l-3-7', 'M18 7l-3 7h6l-3-7'],
  bbq: ['M12 2c1 3 4 4 4 8a4 4 0 1 1-8 0c0-2 1-3.5 2-5 0 1.5 1 2 2 2 0-2-1-3.5 0-5z', 'M5 17h14', 'M7 17l-2 5', 'M17 17l2 5'],
  nearby: ['M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z', 'M12 10m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0'],
  wakeLock: ['M12 2v2', 'M12 20v2', 'M4.93 4.93l1.41 1.41', 'M17.66 17.66l1.41 1.41', 'M2 12h2', 'M20 12h2', 'M6.34 17.66l-1.41 1.41', 'M19.07 4.93l-1.41 1.41', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  themeMoon: ['M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'],
  themeSun: ['M12 2v2', 'M12 20v2', 'M4.93 4.93l1.41 1.41', 'M17.66 17.66l1.41 1.41', 'M2 12h2', 'M20 12h2', 'M6.34 17.66l-1.41 1.41', 'M19.07 4.93l-1.41 1.41', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  close: ['M18 6L6 18', 'M6 6l12 12'],
  whatsapp: ['M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z'],
  pdf: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M16 13H8', 'M16 17H8', 'M10 9H8']
});

/**
 * Extrai iniciais seguras para o avatar circular.
 * @param {string} name
 * @returns {string}
 */
function getInitials(name) {
  if (typeof name !== 'string' || !name.trim()) return 'V';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Componente de Menu Lateral Vertical (Drawer estilo Hambúrguer).
 * Totalmente construído via DOM API e acessível por teclado/backdrop.
 */
export class DrawerMenu {
  /**
   * @param {{
   *   mountEl: HTMLElement,
   *   triggerBtn: HTMLButtonElement,
   *   onNavigate: (action: string) => void,
   *   onAuthAction: () => void,
   *   onToggleTheme: () => void,
   *   onExportWhatsApp: () => void,
   *   onExportPdf: () => void
   * }} options
   */
  constructor(options) {
    this._mountEl = options.mountEl;
    this._triggerBtns = Array.isArray(options.triggerBtns)
      ? options.triggerBtns.filter(Boolean)
      : [options.triggerBtn].filter(Boolean);
    this._lastTriggerBtn = this._triggerBtns[0] || null;
    this._onNavigate = options.onNavigate;
    this._onAuthAction = options.onAuthAction;
    this._onToggleTheme = options.onToggleTheme;
    this._onToggleWakeLock = options.onToggleWakeLock || (() => {});
    this._onExportWhatsApp = options.onExportWhatsApp;
    this._onExportPdf = options.onExportPdf;

    this._isOpen = false;
    this._activeSection = 'dashboard';
    this._els = {};

    this._buildDom();
    this._bindEvents();
  }

  /**
   * Registra um botão gatilho adicional para abrir/fechar o Drawer e sincronizar aria-expanded.
   * @param {HTMLButtonElement | null} btn
   */
  addTriggerButton(btn) {
    if (!btn || this._triggerBtns.includes(btn)) return;
    this._triggerBtns.push(btn);
    btn.setAttribute('aria-expanded', String(this._isOpen));
  }

  get isOpen() {
    return this._isOpen;
  }

  _buildDom() {
    this._mountEl.replaceChildren();

    const backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop';
    backdrop.hidden = true;

    const panel = document.createElement('aside');
    panel.id = 'drawer-panel';
    panel.className = 'drawer-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Menu de navegação lateral');
    panel.hidden = true;

    // Cabeçalho de Perfil
    const profileSection = document.createElement('div');
    profileSection.className = 'drawer-profile';

    const profileTop = document.createElement('div');
    profileTop.className = 'drawer-profile-top';

    const avatar = document.createElement('div');
    avatar.className = 'drawer-avatar';
    avatar.textContent = 'V';

    const userMeta = document.createElement('div');
    userMeta.className = 'drawer-user-meta';

    const userName = document.createElement('strong');
    userName.className = 'drawer-user-name';
    userName.textContent = 'Visitante';

    const userEmail = document.createElement('span');
    userEmail.className = 'drawer-user-email';
    userEmail.textContent = 'Modo Local (Offline)';

    userMeta.append(userName, userEmail);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'drawer-close-btn';
    closeBtn.appendChild(createSvgIcon(ICONS.close));
    closeBtn.setAttribute('aria-label', 'Fechar menu lateral');
    closeBtn.setAttribute('title', 'Fechar menu lateral');

    profileTop.append(avatar, userMeta, closeBtn);

    const authBtn = document.createElement('button');
    authBtn.type = 'button';
    authBtn.className = 'btn-primary drawer-auth-btn';
    authBtn.textContent = 'Entrar / Criar Conta';

    profileSection.append(profileTop, authBtn);

    // Navegação Vertical Principal
    const nav = document.createElement('nav');
    nav.className = 'drawer-nav';
    nav.setAttribute('aria-label', 'Seções principais');

    const navItems = [
      { id: 'dashboard', label: 'Painel Principal', icon: ICONS.dashboard },
      { id: 'checklist', label: 'Checklist Atual', icon: ICONS.checklist },
      { id: 'my-lists', label: 'Minhas Listas', icon: ICONS.lists },
      { id: 'shared-lists', label: 'Compartilhadas Comigo', icon: ICONS.shared },
      { id: 'permissions', label: 'Compartilhar & Permissões', icon: ICONS.permissions },
      { id: 'budget', label: 'Orçamento Mensal', icon: ICONS.budget },
      { id: 'unit-compare', label: 'Calculadora Kg/L', icon: ICONS.compare },
      { id: 'bbq-calc', label: 'Gerador de Churrasco', icon: ICONS.bbq },
      { id: 'nearby-places', label: 'Perto de mim', icon: ICONS.nearby }
    ];

    const navButtons = {};
    navItems.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'drawer-nav-item';
      btn.dataset.navId = item.id;

      const iconWrap = document.createElement('span');
      iconWrap.className = 'drawer-nav-icon';
      iconWrap.appendChild(createSvgIcon(item.icon));

      const labelSpan = document.createElement('span');
      labelSpan.className = 'drawer-nav-label';
      labelSpan.textContent = item.label;

      const countBadge = document.createElement('span');
      countBadge.className = 'drawer-nav-badge';
      countBadge.hidden = true;

      btn.append(iconWrap, labelSpan, countBadge);
      btn.addEventListener('click', () => {
        this.close();
        this._onNavigate(item.id);
      });

      navButtons[item.id] = { btn, countBadge };
      nav.appendChild(btn);
    });

    // Seção Inferior (Wake Lock + Tema + Exportação + Versão)
    const bottomSection = document.createElement('div');
    bottomSection.className = 'drawer-bottom';

    const wakeBtn = document.createElement('button');
    wakeBtn.type = 'button';
    wakeBtn.className = 'drawer-action-btn';
    wakeBtn.setAttribute('aria-pressed', 'false');

    const wakeIconWrap = document.createElement('span');
    wakeIconWrap.className = 'drawer-nav-icon';
    wakeIconWrap.appendChild(createSvgIcon(ICONS.wakeLock));

    const wakeLabel = document.createElement('span');
    wakeLabel.className = 'drawer-nav-label';
    wakeLabel.textContent = 'Manter Tela Acesa';

    const wakeBadge = document.createElement('span');
    wakeBadge.className = 'wake-lock-badge';
    wakeBadge.textContent = 'Off';

    wakeBtn.append(wakeIconWrap, wakeLabel, wakeBadge);
    wakeBtn.addEventListener('click', () => {
      this._onToggleWakeLock();
    });

    const themeBtn = document.createElement('button');
    themeBtn.type = 'button';
    themeBtn.className = 'drawer-action-btn';

    const themeIconWrap = document.createElement('span');
    themeIconWrap.className = 'drawer-nav-icon';
    themeIconWrap.appendChild(createSvgIcon(ICONS.themeMoon));

    const themeLabel = document.createElement('span');
    themeLabel.textContent = 'Alternar Tema Escuro';

    themeBtn.append(themeIconWrap, themeLabel);
    themeBtn.addEventListener('click', () => {
      this._onToggleTheme();
    });

    const exportRow = document.createElement('div');
    exportRow.className = 'drawer-export-row';

    const waBtn = document.createElement('button');
    waBtn.type = 'button';
    waBtn.className = 'drawer-export-btn drawer-export-wa';
    waBtn.append(createSvgIcon(ICONS.whatsapp), document.createTextNode('WhatsApp'));
    waBtn.addEventListener('click', () => {
      this.close();
      this._onExportWhatsApp();
    });

    const pdfBtn = document.createElement('button');
    pdfBtn.type = 'button';
    pdfBtn.className = 'drawer-export-btn drawer-export-pdf';
    pdfBtn.append(createSvgIcon(ICONS.pdf), document.createTextNode('PDF'));
    pdfBtn.addEventListener('click', () => {
      this.close();
      this._onExportPdf();
    });

    exportRow.append(waBtn, pdfBtn);

    const footer = document.createElement('footer');
    footer.className = 'drawer-footer';
    footer.textContent = APP_VERSION;

    bottomSection.append(wakeBtn, themeBtn, exportRow, footer);

    panel.append(profileSection, nav, bottomSection);
    this._mountEl.append(backdrop, panel);

    this._els = {
      backdrop,
      panel,
      avatar,
      userName,
      userEmail,
      closeBtn,
      authBtn,
      navButtons,
      wakeBtn,
      wakeBadge,
      themeIconWrap,
      themeLabel
    };
  }

  _bindEvents() {
    this._triggerBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this._lastTriggerBtn = btn;
        this.toggle();
      });
    });
    this._els.closeBtn.addEventListener('click', () => this.close());
    this._els.backdrop.addEventListener('click', () => this.close());
    this._els.authBtn.addEventListener('click', () => {
      this.close();
      this._onAuthAction();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this._isOpen) {
        this.close();
      }
    });
  }

  open(triggerEl = null) {
    if (triggerEl) this._lastTriggerBtn = triggerEl;
    if (this._isOpen) return;
    this._isOpen = true;
    this._els.backdrop.hidden = false;
    this._els.panel.hidden = false;

    requestAnimationFrame(() => {
      this._els.backdrop.classList.add('open');
      this._els.panel.classList.add('open');
    });

    this._triggerBtns.forEach((btn) => btn.setAttribute('aria-expanded', 'true'));
    this._els.closeBtn.focus();
  }

  close() {
    if (!this._isOpen) return;
    this._isOpen = false;
    this._els.backdrop.classList.remove('open');
    this._els.panel.classList.remove('open');
    this._triggerBtns.forEach((btn) => btn.setAttribute('aria-expanded', 'false'));

    setTimeout(() => {
      if (!this._isOpen) {
        this._els.backdrop.hidden = true;
        this._els.panel.hidden = true;
      }
    }, 220);

    if (this._lastTriggerBtn && !this._lastTriggerBtn.closest('[hidden]')) {
      this._lastTriggerBtn.focus();
    }
  }

  toggle() {
    if (this._isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  /**
   * Atualiza visualmente o estado do drawer (perfil, permissões RBAC, contadores e tema).
   * @param {{
   *   user: { fullName: string, email: string } | null,
   *   permissions: import('../models/ListPermissions.js').ListPermissions,
   *   theme: 'light' | 'dark',
   *   ownListsCount: number,
   *   sharedListsCount: number,
   *   activeSection?: string
   * }} state
   */
  update({
    user,
    permissions,
    strategy,
    theme,
    ownListsCount = 0,
    sharedListsCount = 0,
    wakeLockActive = false,
    wakeLockSupported = true,
    activeSection
  }) {
    if (activeSection) {
      this._activeSection = activeSection;
    }

    if (user) {
      this._els.avatar.textContent = getInitials(user.fullName || user.email);
      this._els.userName.textContent = user.fullName || 'Usuário';
      this._els.userEmail.textContent = user.email || 'Conectado ao Supabase';
      this._els.authBtn.textContent = 'Sair da Conta';
      this._els.authBtn.className = 'btn-secondary drawer-auth-btn';
    } else {
      this._els.avatar.textContent = 'V';
      this._els.userName.textContent = 'Visitante';
      this._els.userEmail.textContent = 'Modo Local (Offline)';
      this._els.authBtn.textContent = 'Entrar / Criar Conta';
      this._els.authBtn.className = 'btn-primary drawer-auth-btn';
    }

    // Visibilidade por RBAC e por estratégia de lista
    const permNav = this._els.navButtons.permissions.btn;
    permNav.hidden = !permissions.canManageMembers;

    const budgetNav = this._els.navButtons.budget.btn;
    budgetNav.hidden = !permissions.canEditSettings || (strategy && !strategy.showBudget);

    const bbqNav = this._els.navButtons['bbq-calc'].btn;
    bbqNav.hidden = !(strategy && strategy.showBbqGenerator);

    const nearbyNav = this._els.navButtons['nearby-places'].btn;
    nearbyNav.hidden = !user;

    // Badges de contagem
    const myBadge = this._els.navButtons['my-lists'].countBadge;
    myBadge.textContent = String(ownListsCount);
    myBadge.hidden = ownListsCount <= 0;

    const sharedBadge = this._els.navButtons['shared-lists'].countBadge;
    sharedBadge.textContent = String(sharedListsCount);
    sharedBadge.hidden = sharedListsCount <= 0;

    // Wake Lock toggle
    this._els.wakeBtn.hidden = !wakeLockSupported;
    this._els.wakeBtn.setAttribute('aria-pressed', String(Boolean(wakeLockActive)));
    this._els.wakeBadge.textContent = wakeLockActive ? 'On' : 'Off';
    this._els.wakeBadge.classList.toggle('is-active', Boolean(wakeLockActive));

    // Destaque da seção ativa
    Object.entries(this._els.navButtons).forEach(([id, entry]) => {
      entry.btn.classList.toggle('active', id === this._activeSection);
    });

    const isDark = theme === 'dark';
    this._els.themeIconWrap.replaceChildren(createSvgIcon(isDark ? ICONS.themeSun : ICONS.themeMoon));
    this._els.themeLabel.textContent = isDark
      ? 'Alternar para Tema Claro'
      : 'Alternar para Tema Escuro';
  }
}
