import { ShoppingItem } from '../models/ShoppingItem.js';
import { ShoppingList } from '../models/ShoppingList.js';
import {
  DEFAULT_LIST_TYPE,
  getAllListStrategies,
  getListStrategy
} from '../models/ListStrategy.js';
import {
  INVITABLE_ROLES,
  ListPermissions,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS
} from '../models/ListPermissions.js';
import { UnitPriceComparator } from '../services/UnitPriceComparator.js';
import { BbqCalculator } from '../services/BbqCalculator.js';
import { WakeLockService } from '../services/WakeLockService.js';
import { IntelligenceService, buildSafeMapsUrl, sanitizeHttpsUrl } from '../services/IntelligenceService.js';
import { ListTextParserService } from '../services/ListTextParserService.js';
import { formatCurrency, formatQuantity } from '../utils/formatters.js';
import { DrawerMenu } from './DrawerMenu.js';
import { DashboardUI } from './DashboardUI.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ACTIVITY_THROTTLE_MS = 30_000;
const GOOGLE_AUTH_RESET_TIMEOUT_MS = 3_500;
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

/**
 * Cria um ícone SVG linear vetorial via DOM API (zero innerHTML).
 * @param {string[]} paths
 * @param {{ size?: number, strokeWidth?: number }} [options]
 * @returns {SVGSVGElement}
 */
function createLinearSvgIcon(paths, { size = 18, strokeWidth = 1.6 } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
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

const UI_ICONS = Object.freeze({
  brand: ['M9 11l3 3L22 4', 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'],
  menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  arrowLeft: ['M19 12H5', 'M12 19l-7-7 7-7'],
  moon: ['M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'],
  sun: ['M12 2v2', 'M12 20v2', 'M4.93 4.93l1.41 1.41', 'M17.66 17.66l1.41 1.41', 'M2 12h2', 'M20 12h2', 'M6.34 17.66l-1.41 1.41', 'M19.07 4.93l-1.41 1.41', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  user: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  mail: ['M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M22 6l-10 7L2 6'],
  lock: ['M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z', 'M7 11V7a5 5 0 0 1 10 0v4'],
  eye: ['M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
  eyeOff: ['M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94', 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19', 'M14.12 14.12a3 3 0 1 1-4.24-4.24', 'M1 1l22 22'],
  plus: ['M12 5v14', 'M5 12h14'],
  close: ['M18 6L6 18', 'M6 6l12 12'],
  edit: ['M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7', 'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z'],
  trash: ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.35-4.35'],
  listEmpty: ['M9 11l3 3L22 4', 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'],
  whatsapp: ['M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z'],
  pdf: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M16 13H8', 'M16 17H8', 'M10 9H8'],
  importText: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M12 18v-6', 'M9 15l3-3 3 3']
});

const CATEGORY_SLUGS = Object.freeze({
  'Hortifruti': 'hortifruti',
  'Açougue & Frios': 'acougue',
  'Mercearia': 'mercearia',
  'Bebidas': 'bebidas',
  'Limpeza': 'limpeza',
  'Higiene': 'higiene',
  'Outros': 'outros'
});

/**
 * Cria o ícone SVG oficial do Google via DOM API (sem innerHTML).
 * @returns {SVGSVGElement}
 */
function createGoogleLogoSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');

  const segments = [
    {
      fill: '#4285F4',
      d: 'M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z'
    },
    {
      fill: '#34A853',
      d: 'M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z'
    },
    {
      fill: '#FBBC05',
      d: 'M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z'
    },
    {
      fill: '#EA4335',
      d: 'M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z'
    }
  ];

  segments.forEach(({ fill, d }) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('fill', fill);
    path.setAttribute('d', d);
    svg.appendChild(path);
  });

  return svg;
}

/**
 * Controlador de interface desacoplado das regras de negócio.
 * Opera exclusivamente via DOM API (sem innerHTML, alert ou confirm) e aplica RBAC.
 */
export class ChecklistUI {
  /**
   * @param {{
   *   repository: import('../repositories/SupabaseRepository.js').SupabaseRepository,
   *   whatsappAdapter: import('../adapters/WhatsAppAdapter.js').WhatsAppAdapter,
   *   pdfAdapter: import('../adapters/PdfAdapter.js').PdfAdapter
   * }} dependencies
   */
  constructor({ repository, whatsappAdapter, pdfAdapter }) {
    this._repo = repository;
    this._whatsapp = whatsappAdapter;
    this._pdf = pdfAdapter;

    this._lists = [];
    this._activeListMeta = null;
    this._list = new ShoppingList();
    this._permissions = ListPermissions.fromRole('owner');
    this._unsubscribeRealtime = () => {};

    this._editingItemId = null;
    this._confirmAction = null;
    this._listsTab = 'own';
    this._authMode = 'signin';
    this._authPasswordVisible = false;
    this._isAuthSubmitting = false;
    this._isGoogleRedirecting = false;
    this._googleAuthResetTimer = null;
    this._pendingInviteToken = null;
    this._theme = 'light';
    this._drawer = null;
    this._dashboard = null;
    this._currentView = 'dashboard';
    this._lookupTarget = 'add';
    this._importMode = 'create-list';
    this._importTypeManuallyChanged = false;
    this._lastImportParse = null;
    this._lastActivityTick = 0;
    this._wakeLock = new WakeLockService({
      onChange: () => this._syncDrawerState()
    });
    this._intelligence = new IntelligenceService({
      repository: this._repo
    });
    this._dom = {};
  }

  /**
   * Inicializa a UI, aplica o Auth Gate obrigatório (com regra de 7 dias),
   * carrega listas/permissões e processa convites na URL.
   * @param {{
   *   inviteToken?: string | null,
   *   oauthResult?: { handled: boolean, user?: object | null, error?: string, isPasswordRecovery?: boolean } | null,
   *   sessionExpiredReason?: string | null
   * }} [bootOptions]
   */
  async init(bootOptions = {}) {
    this._cacheElements();
    this._hydrateStaticIcons();
    this._populateSelects();
    this._buildGoogleAuthButton();

    const settings = this._repo.loadSettings();
    this._initTheme(settings.theme);

    this._drawer = new DrawerMenu({
      mountEl: this._dom.drawerMount,
      triggerBtn: this._dom.drawerOpenBtn,
      onNavigate: (action) => this._handleDrawerNavigate(action),
      onAuthAction: () => this._handleDrawerAuthAction(),
      onToggleTheme: () => this._applyTheme(this._theme === 'dark' ? 'light' : 'dark', true),
      onToggleWakeLock: () => this._handleToggleWakeLock(),
      onExportWhatsApp: () => this._handleShare(),
      onExportPdf: () => this._handlePdf()
    });

    this._dashboard = new DashboardUI({
      mountEl: this._dom.dashboardView,
      onOpenDrawer: () => this._drawer.open(this._dashboard.drawerTriggerBtn),
      onToggleTheme: () => this._applyTheme(this._theme === 'dark' ? 'light' : 'dark', true),
      onNewList: () => this._openNewListCreation(),
      onImportText: () => this._openImportModal('create-list'),
      onOpenList: (listId) => this._openListFromDashboard(listId),
      onDuplicateList: (listId, listName) => this._handleDuplicateList(listId, listName)
    });
    this._drawer.addTriggerButton(this._dashboard.drawerTriggerBtn);
    this._dashboard.setTheme(this._theme);

    this._bindEvents();

    if (typeof this._repo.setSessionExpiredHandler === 'function') {
      this._repo.setSessionExpiredHandler(({ reason, message }) => {
        this._handleSessionExpired(reason, message);
      });
    }

    this._bindActivityTracking();

    const inviteToken = bootOptions.inviteToken || null;
    if (inviteToken) {
      this._pendingInviteToken = inviteToken;
    }

    const oauthResult = bootOptions.oauthResult || null;
    const expiredReason = bootOptions.sessionExpiredReason || null;

    // Auth Gate obrigatório quando o Supabase está configurado
    if (typeof this._repo.requiresAuth === 'function' && this._repo.requiresAuth()) {
      const initialMode = this._pendingInviteToken ? 'signup' : 'signin';
      this._showAuthScreen(initialMode);

      if (oauthResult && oauthResult.handled && oauthResult.error) {
        this._showAuthFeedback(oauthResult.error, 'error');
        this.showToast(oauthResult.error, 'error');
      } else if (expiredReason === 'inactivity') {
        this._showAuthFeedback(
          'Sua sessão expirou após 7 dias de inatividade. Entre novamente para acessar suas listas.',
          'warning'
        );
      }
      return;
    }

    // Sessão válida em nuvem (ou modo local sem Supabase configurado)
    if (this._repo.isAuthenticated() && typeof this._repo.touchActivity === 'function') {
      this._repo.touchActivity();
    }

    this._showAppShell();

    if (oauthResult && oauthResult.handled) {
      if (oauthResult.error) {
        this.showToast(oauthResult.error, 'error');
      } else if (oauthResult.isPasswordRecovery) {
        this._openRecoveryModal();
      } else if (oauthResult.user) {
        this.showToast(`Conectado como ${oauthResult.user.fullName}.`, 'success');
      }
    }

    if (this._pendingInviteToken) {
      await this._handleIncomingInvite(this._pendingInviteToken);
      return;
    }

    // Tela inicial pós-login = Painel Principal
    await this._openDashboard();
  }

  _hydrateStaticIcons() {
    if (this._dom.authBrandIcon) {
      this._dom.authBrandIcon.replaceChildren(createLinearSvgIcon(UI_ICONS.brand, { size: 17, strokeWidth: 2 }));
    }
    if (this._dom.authIconName) {
      this._dom.authIconName.replaceChildren(createLinearSvgIcon(UI_ICONS.user, { size: 18, strokeWidth: 1.6 }));
    }
    if (this._dom.authIconEmail) {
      this._dom.authIconEmail.replaceChildren(createLinearSvgIcon(UI_ICONS.mail, { size: 18, strokeWidth: 1.6 }));
    }
    if (this._dom.authIconPassword) {
      this._dom.authIconPassword.replaceChildren(createLinearSvgIcon(UI_ICONS.lock, { size: 18, strokeWidth: 1.6 }));
    }
    this._renderPasswordToggleIcon();

    if (this._dom.drawerOpenIcon) {
      this._dom.drawerOpenIcon.replaceChildren(createLinearSvgIcon(UI_ICONS.menu, { size: 20, strokeWidth: 1.8 }));
    }
    if (this._dom.iconBackDashboard) {
      this._dom.iconBackDashboard.replaceChildren(createLinearSvgIcon(UI_ICONS.arrowLeft, { size: 16, strokeWidth: 2 }));
    }
    if (this._dom.iconAddSubmit) {
      this._dom.iconAddSubmit.replaceChildren(createLinearSvgIcon(UI_ICONS.plus, { size: 18, strokeWidth: 2 }));
    }
    if (this._dom.iconChecklistImport) {
      this._dom.iconChecklistImport.replaceChildren(createLinearSvgIcon(UI_ICONS.importText, { size: 16, strokeWidth: 1.8 }));
    }
    if (this._dom.iconClearSearch) {
      this._dom.iconClearSearch.replaceChildren(createLinearSvgIcon(UI_ICONS.close, { size: 15, strokeWidth: 2 }));
    }
    if (this._dom.iconBtnShare) {
      this._dom.iconBtnShare.replaceChildren(createLinearSvgIcon(UI_ICONS.whatsapp, { size: 18, strokeWidth: 1.8 }));
    }
    if (this._dom.iconBtnPdf) {
      this._dom.iconBtnPdf.replaceChildren(createLinearSvgIcon(UI_ICONS.pdf, { size: 18, strokeWidth: 1.8 }));
    }
  }

  _renderPasswordToggleIcon() {
    const btn = this._dom.authTogglePasswordBtn;
    if (!btn) return;
    const isVisible = this._authPasswordVisible;
    btn.replaceChildren(
      createLinearSvgIcon(isVisible ? UI_ICONS.eyeOff : UI_ICONS.eye, { size: 18, strokeWidth: 1.6 })
    );
    btn.setAttribute('aria-label', isVisible ? 'Ocultar senha' : 'Mostrar senha');
    btn.setAttribute('aria-pressed', String(isVisible));
  }

  _bindActivityTracking() {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pageshow', (event) => {
        const isAuthVisible = Boolean(this._dom.authScreen && !this._dom.authScreen.hidden);
        if (event?.persisted || isAuthVisible) {
          this._resetAuthLoadingState();
        }
      });

      window.addEventListener('focus', () => {
        const isAuthVisible = Boolean(this._dom.authScreen && !this._dom.authScreen.hidden);
        if (isAuthVisible && !this._isAuthSubmitting) {
          const isStuckGoogleBtn = this._isGoogleRedirecting
            || this._dom.authGoogleBtn?.getAttribute('aria-busy') === 'true'
            || (this._repo.isCloudConfigured() && Boolean(this._dom.authGoogleBtn?.disabled));
          if (isStuckGoogleBtn) {
            this._resetAuthLoadingState();
          }
        }
      });

      window.addEventListener('pagehide', () => {
        this._clearGoogleAuthResetTimer();
      });
    }

    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;

    const recordInteraction = () => {
      if (typeof this._repo.touchActivity !== 'function' || !this._repo.isAuthenticated()) return;
      const now = Date.now();
      if (now - this._lastActivityTick < ACTIVITY_THROTTLE_MS) return;
      this._lastActivityTick = now;
      this._repo.touchActivity();
    };

    document.addEventListener('pointerdown', recordInteraction, { passive: true });
    document.addEventListener('keydown', recordInteraction, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;

      // Ao retornar para a tela de login (ex.: cancelar escolha de conta Google no iOS/PWA),
      // restaura o botão caso esteja preso no estado de redirecionamento.
      if (this._dom.authScreen && !this._dom.authScreen.hidden) {
        const isStuckGoogleBtn = this._isGoogleRedirecting
          || this._dom.authGoogleBtn?.getAttribute('aria-busy') === 'true'
          || (this._repo.isCloudConfigured() && Boolean(this._dom.authGoogleBtn?.disabled));

        if (!this._isAuthSubmitting && isStuckGoogleBtn) {
          this._resetAuthLoadingState();
        }
        return;
      }

      if (!this._repo.isCloudConfigured()) return;

      if (typeof this._repo.checkInactivityOnResume === 'function') {
        const result = this._repo.checkInactivityOnResume();
        if (result.hadSession && !result.expired) {
          this._lastActivityTick = Date.now();
        }
      }
    });
  }

  _clearGoogleAuthResetTimer() {
    if (this._googleAuthResetTimer !== null) {
      clearTimeout(this._googleAuthResetTimer);
      this._googleAuthResetTimer = null;
    }
  }

  /**
   * Restaura o estado interativo dos botões da Tela de Login (ex.: retorno via bfcache
   * ou cancelamento da tela de escolha de conta do Google no mobile/iOS).
   */
  _resetAuthLoadingState() {
    this._clearGoogleAuthResetTimer();
    this._isGoogleRedirecting = false;

    const configured = this._repo.isCloudConfigured();

    if (this._dom.authGoogleBtn) {
      this._dom.authGoogleBtn.disabled = !configured;
      this._dom.authGoogleBtn.setAttribute('aria-busy', 'false');
      this._buildGoogleAuthButton('Continuar com Google');
    }

    if (this._dom.authSubmitBtn && !this._isAuthSubmitting) {
      this._dom.authSubmitBtn.disabled = !configured;
      this._dom.authSubmitBtn.setAttribute('aria-busy', 'false');
      this._dom.authSubmitBtn.textContent = this._authMode === 'signup' ? 'Criar conta' : 'Entrar';
    }
  }

  _closeAllModals() {
    if (this._drawer && this._drawer.isOpen) {
      this._drawer.close();
    }
    [
      this._dom.editModal,
      this._dom.budgetModal,
      this._dom.confirmModal,
      this._dom.listsModal,
      this._dom.shareModal,
      this._dom.recoveryModal,
      this._dom.compareModal,
      this._dom.bbqModal,
      this._dom.nearbyModal,
      this._dom.lookupModal,
      this._dom.importTextModal
    ].forEach((modal) => {
      if (modal && !modal.hidden) this._closeModal(modal);
    });
  }

  _showAppShell() {
    if (this._dom.authScreen) this._dom.authScreen.hidden = true;
    if (this._dom.appShell) this._dom.appShell.hidden = false;
  }

  _handleSessionExpired(reason, message) {
    // Evita repetição caso o usuário já esteja na tela de login sem sessão ativa
    if (this._dom.authScreen && !this._dom.authScreen.hidden) {
      return;
    }

    this._unsubscribeRealtime();
    this._lists = [];
    this._activeListMeta = null;
    this._list = new ShoppingList();
    this._closeAllModals();

    const feedback = message || (reason === 'inactivity'
      ? 'Sua sessão expirou após 7 dias de inatividade. Faça login novamente.'
      : 'Sua sessão expirou. Faça login novamente para continuar.');

    this._showAuthScreen('signin');
    this._showAuthFeedback(feedback, reason === 'inactivity' ? 'warning' : 'error');
    this.showToast(feedback, 'warning');
  }

  _cacheElements() {
    this._dom = {
      // Shell principal, Painel, Checklist e Tela Dedicada de Login
      appShell: document.getElementById('app-shell'),
      dashboardView: document.getElementById('dashboard-view'),
      checklistView: document.getElementById('checklist-view'),
      backDashboardBtn: document.getElementById('btn-back-dashboard'),
      iconBackDashboard: document.getElementById('icon-back-dashboard'),
      authScreen: document.getElementById('auth-screen'),
      authBrandIcon: document.getElementById('auth-brand-icon'),
      authThemeToggleBtn: document.getElementById('btn-auth-theme-toggle'),
      authThemeIcon: document.getElementById('auth-theme-icon'),
      authScreenTitle: document.getElementById('auth-screen-title'),
      authScreenSubtitle: document.getElementById('auth-screen-subtitle'),
      authIconName: document.getElementById('auth-icon-name'),
      authIconEmail: document.getElementById('auth-icon-email'),
      authIconPassword: document.getElementById('auth-icon-password'),
      authTogglePasswordBtn: document.getElementById('btn-auth-toggle-password'),
      authForgotRow: document.getElementById('auth-forgot-row'),
      authSwitchText: document.getElementById('auth-switch-text'),
      authSwitchModeBtn: document.getElementById('btn-auth-switch-mode'),

      // Header e Drawer
      drawerMount: document.getElementById('drawer-mount'),
      drawerOpenBtn: document.getElementById('btn-drawer-open'),
      drawerOpenIcon: document.getElementById('drawer-open-icon'),
      activeListTitle: document.getElementById('active-list-title'),
      activeRoleBadge: document.getElementById('active-role-badge'),
      headerSubtitle: document.getElementById('header-subtitle'),
      themeToggleBtn: document.getElementById('btn-theme-toggle'),
      themeIcon: document.getElementById('theme-icon'),
      readonlyBanner: document.getElementById('readonly-banner'),

      // Ícones de botões principais
      iconAddSubmit: document.getElementById('icon-add-submit'),
      checklistImportBtn: document.getElementById('btn-checklist-import'),
      iconChecklistImport: document.getElementById('icon-checklist-import'),
      iconClearSearch: document.getElementById('icon-clear-search'),
      iconBtnShare: document.getElementById('icon-btn-share'),
      iconBtnPdf: document.getElementById('icon-btn-pdf'),

      // Resumo financeiro e orçamento
      summaryLabel1: document.getElementById('summary-label-1'),
      summaryLabel2: document.getElementById('summary-label-2'),
      summaryLabel3: document.getElementById('summary-label-3'),
      totalInCart: document.getElementById('total-in-cart'),
      totalRemaining: document.getElementById('total-remaining'),
      totalGrand: document.getElementById('total-grand'),
      countInCart: document.getElementById('count-in-cart'),
      countRemaining: document.getElementById('count-remaining'),
      countTotal: document.getElementById('count-total'),
      budgetSection: document.getElementById('budget-section'),
      budgetText: document.getElementById('budget-text'),
      budgetBtn: document.getElementById('btn-budget'),
      budgetBarWrap: document.getElementById('budget-bar-wrap'),
      budgetBarFill: document.getElementById('budget-bar-fill'),

      // Formulário de adição
      addSection: document.getElementById('add-item-section'),
      addForm: document.getElementById('item-form'),
      addMetricsRow: document.getElementById('add-metrics-row'),
      addLookupBtn: document.getElementById('btn-add-lookup'),
      descInput: document.getElementById('desc'),
      categorySelect: document.getElementById('category'),
      qtdInput: document.getElementById('qtd'),
      unitSelect: document.getElementById('unit'),
      priceFieldWrap: document.getElementById('price-field-wrap'),
      priceInput: document.getElementById('price'),

      // Busca, filtros e ações em lote
      searchInput: document.getElementById('search-input'),
      clearSearchBtn: document.getElementById('btn-clear-search'),
      filterButtons: Array.from(document.querySelectorAll('[data-filter]')),
      filterLabelDone: document.getElementById('filter-label-done'),
      filterCountAll: document.getElementById('filter-count-all'),
      filterCountPending: document.getElementById('filter-count-pending'),
      filterCountDone: document.getElementById('filter-count-done'),
      categoryFilterSelect: document.getElementById('category-filter'),
      clearDoneBtn: document.getElementById('btn-clear-done'),
      clearAllBtn: document.getElementById('btn-clear-all'),

      // Lista e exportação
      listEl: document.getElementById('list'),
      shareBtn: document.getElementById('btn-share'),
      pdfBtn: document.getElementById('btn-pdf'),

      // Modal de edição de item
      editModal: document.getElementById('edit-modal'),
      editForm: document.getElementById('edit-form'),
      editMetricsRow: document.getElementById('edit-metrics-row'),
      editLookupBtn: document.getElementById('btn-edit-lookup'),
      editDesc: document.getElementById('edit-desc'),
      editCategory: document.getElementById('edit-category'),
      editQtd: document.getElementById('edit-qtd'),
      editUnit: document.getElementById('edit-unit'),
      editPriceFieldWrap: document.getElementById('edit-price-field-wrap'),
      editPrice: document.getElementById('edit-price'),
      editCancelBtn: document.getElementById('btn-edit-cancel'),

      // Modal de orçamento
      budgetModal: document.getElementById('budget-modal'),
      budgetForm: document.getElementById('budget-form'),
      budgetInput: document.getElementById('budget-input'),
      budgetClearBtn: document.getElementById('btn-budget-clear'),
      budgetCancelBtn: document.getElementById('btn-budget-cancel'),

      // Modal de confirmação
      confirmModal: document.getElementById('confirm-modal'),
      confirmTitle: document.getElementById('confirm-title'),
      confirmMessage: document.getElementById('confirm-message'),
      confirmCancelBtn: document.getElementById('btn-confirm-cancel'),
      confirmAcceptBtn: document.getElementById('btn-confirm-accept'),

      // Modal de Múltiplas Listas (Minhas Listas / Compartilhadas)
      listsModal: document.getElementById('lists-modal'),
      listsTabOwn: document.getElementById('tab-lists-own'),
      listsTabShared: document.getElementById('tab-lists-shared'),
      listsContainer: document.getElementById('lists-modal-container'),
      newListForm: document.getElementById('new-list-form'),
      newListNameInput: document.getElementById('new-list-name'),
      newListTypeSelect: document.getElementById('new-list-type'),
      listsCloseBtn: document.getElementById('btn-lists-close'),

      // Modal de Compartilhar & Permissões
      shareModal: document.getElementById('share-modal'),
      shareListName: document.getElementById('share-list-name'),
      shareLocalNotice: document.getElementById('share-local-notice'),
      shareOpenAuthBtn: document.getElementById('btn-share-open-auth'),
      inviteForm: document.getElementById('invite-form'),
      inviteRoleSelect: document.getElementById('invite-role-select'),
      inviteRoleHint: document.getElementById('invite-role-hint'),
      inviteResultBox: document.getElementById('invite-result-box'),
      inviteLinkInput: document.getElementById('invite-link-input'),
      inviteCopyBtn: document.getElementById('btn-invite-copy'),
      membersListEl: document.getElementById('members-list'),
      shareCloseBtn: document.getElementById('btn-share-close'),

      // Tela de Autenticação (Entrar / Criar Conta)
      authInviteBanner: document.getElementById('auth-invite-banner'),
      authFeedbackBanner: document.getElementById('auth-feedback-banner'),
      authConfigNotice: document.getElementById('auth-config-notice'),
      authOauthSection: document.getElementById('auth-oauth-section'),
      authGoogleBtn: document.getElementById('btn-auth-google'),
      authPwaHint: document.getElementById('auth-pwa-hint'),
      authForm: document.getElementById('auth-form'),
      authNameGroup: document.getElementById('auth-name-group'),
      authNameInput: document.getElementById('auth-name'),
      authEmailInput: document.getElementById('auth-email'),
      authPasswordInput: document.getElementById('auth-password'),
      authForgotBtn: document.getElementById('btn-auth-forgot'),
      authSubmitBtn: document.getElementById('btn-auth-submit'),
      authCancelBtn: document.getElementById('btn-auth-cancel'),

      // Modal de Redefinição de Senha
      recoveryModal: document.getElementById('recovery-modal'),
      recoveryForm: document.getElementById('recovery-form'),
      recoveryPasswordInput: document.getElementById('recovery-password'),
      recoveryConfirmInput: document.getElementById('recovery-password-confirm'),
      recoveryCancelBtn: document.getElementById('btn-recovery-cancel'),
      recoverySubmitBtn: document.getElementById('btn-recovery-submit'),

      // Modal Calculadora Kg/L
      compareModal: document.getElementById('unit-compare-modal'),
      compareForm: document.getElementById('unit-compare-form'),
      cmpAPrice: document.getElementById('cmp-a-price'),
      cmpAQty: document.getElementById('cmp-a-qty'),
      cmpAUnit: document.getElementById('cmp-a-unit'),
      cmpBPrice: document.getElementById('cmp-b-price'),
      cmpBQty: document.getElementById('cmp-b-qty'),
      cmpBUnit: document.getElementById('cmp-b-unit'),
      compareResult: document.getElementById('unit-compare-result'),
      compareCloseBtn: document.getElementById('btn-compare-close'),

      // Modal Gerador de Churrasco & Rateio
      bbqModal: document.getElementById('bbq-modal'),
      bbqForm: document.getElementById('bbq-form'),
      bbqAdults: document.getElementById('bbq-adults'),
      bbqChildren: document.getElementById('bbq-children'),
      bbqDrinkers: document.getElementById('bbq-drinkers'),
      bbqHours: document.getElementById('bbq-hours'),
      bbqSplitPreview: document.getElementById('bbq-split-preview'),
      bbqUpdatePayersBtn: document.getElementById('btn-bbq-update-payers'),
      bbqCloseBtn: document.getElementById('btn-bbq-close'),

      // Modal Radar "Perto de mim"
      nearbyModal: document.getElementById('nearby-modal'),
      nearbySubtitle: document.getElementById('nearby-subtitle'),
      nearbySearchBtn: document.getElementById('btn-nearby-search'),
      nearbyResults: document.getElementById('nearby-results'),
      nearbyCloseBtn: document.getElementById('btn-nearby-close'),

      // Modal Consulta EAN / Referência Online
      lookupModal: document.getElementById('item-lookup-modal'),
      lookupForm: document.getElementById('item-lookup-form'),
      lookupInput: document.getElementById('lookup-query-input'),
      lookupSubmitBtn: document.getElementById('btn-lookup-submit'),
      lookupResults: document.getElementById('lookup-results'),
      lookupCloseBtn: document.getElementById('btn-lookup-close'),

      // Modal Importar Lista por Texto
      importTextModal: document.getElementById('import-text-modal'),
      importModalTitle: document.getElementById('import-modal-title'),
      importModalSubtitle: document.getElementById('import-modal-subtitle'),
      importTextForm: document.getElementById('import-text-form'),
      importNewListFields: document.getElementById('import-new-list-fields'),
      importListNameInput: document.getElementById('import-list-name'),
      importListTypeSelect: document.getElementById('import-list-type'),
      importTextInput: document.getElementById('import-text-input'),
      importPreviewBox: document.getElementById('import-preview-box'),
      importPreviewSummary: document.getElementById('import-preview-summary'),
      importPreviewIgnored: document.getElementById('import-preview-ignored'),
      importPreviewGroups: document.getElementById('import-preview-groups'),
      importCancelBtn: document.getElementById('btn-import-cancel'),
      importSubmitBtn: document.getElementById('btn-import-submit'),

      // Toasts
      toastContainer: document.getElementById('toast-container')
    };
  }

  _populateSelects() {
    this._syncStrategyControls(getListStrategy(DEFAULT_LIST_TYPE));

    const typeSelects = [this._dom.newListTypeSelect, this._dom.importListTypeSelect].filter(Boolean);
    typeSelects.forEach((typeSelect) => {
      typeSelect.replaceChildren();
      getAllListStrategies().forEach((strategy) => {
        const opt = document.createElement('option');
        opt.value = strategy.type;
        opt.textContent = strategy.label;
        typeSelect.appendChild(opt);
      });
    });

    const roleSelect = this._dom.inviteRoleSelect;
    roleSelect.replaceChildren();
    const roleOptions = [
      { value: 'viewer', label: 'Somente leitura (viewer)' },
      { value: 'editor', label: 'Editor de lista (editor)' },
      { value: 'admin', label: 'Administração compartilhada (admin)' }
    ];
    roleOptions.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.value;
      opt.textContent = item.label;
      roleSelect.appendChild(opt);
    });
    this._updateInviteRoleHint();
  }

  _syncStrategyControls(strategy) {
    this._fillSelect(this._dom.unitSelect, strategy.units, strategy.defaultUnit);
    this._fillSelect(this._dom.editUnit, strategy.units, strategy.defaultUnit);
    this._fillSelect(this._dom.categorySelect, strategy.categories, strategy.defaultCategory);
    this._fillSelect(this._dom.editCategory, strategy.categories, strategy.defaultCategory);

    const catFilter = this._dom.categoryFilterSelect;
    catFilter.replaceChildren();
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'Todas as categorias';
    catFilter.appendChild(allOpt);
    strategy.categories.forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      catFilter.appendChild(opt);
    });

    this._dom.descInput.placeholder = strategy.itemPlaceholder;
    this._dom.filterLabelDone.textContent = strategy.doneFilterLabel;
    this._dom.clearDoneBtn.textContent = strategy.clearDoneLabel;

    this._dom.priceFieldWrap.hidden = !strategy.showPrices;
    this._dom.editPriceFieldWrap.hidden = !strategy.showPrices;
    this._dom.addMetricsRow.className = strategy.showPrices ? 'field-row-3' : 'field-row-2-compact';
    this._dom.editMetricsRow.className = strategy.showPrices ? 'field-row-3' : 'field-row-2-compact';
  }

  _buildGoogleAuthButton(labelText = 'Continuar com Google') {
    const btn = this._dom.authGoogleBtn;
    if (!btn) return;
    btn.replaceChildren();
    const label = document.createElement('span');
    label.textContent = labelText;
    btn.append(createGoogleLogoSvg(), label);
  }

  _fillSelect(selectEl, options, defaultValue) {
    selectEl.replaceChildren();
    options.forEach((val) => {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = val;
      if (val === defaultValue) opt.selected = true;
      selectEl.appendChild(opt);
    });
  }

  _initTheme(savedTheme) {
    const prefersDark = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches;

    const initialTheme = savedTheme || (prefersDark ? 'dark' : 'light');
    this._applyTheme(initialTheme, false);
  }

  _applyTheme(theme, persist = true) {
    this._theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', this._theme);

    const isDark = this._theme === 'dark';
    const themePaths = isDark ? UI_ICONS.sun : UI_ICONS.moon;
    const ariaText = isDark
      ? 'Alternar tema claro/escuro (ativar modo claro)'
      : 'Alternar tema claro/escuro (ativar modo escuro)';

    if (this._dom.themeIcon) {
      this._dom.themeIcon.replaceChildren(createLinearSvgIcon(themePaths, { size: 18, strokeWidth: 1.8 }));
    }
    if (this._dom.themeToggleBtn) {
      this._dom.themeToggleBtn.setAttribute('aria-label', ariaText);
      this._dom.themeToggleBtn.setAttribute('title', 'Alternar tema claro/escuro');
    }

    if (this._dom.authThemeIcon) {
      this._dom.authThemeIcon.replaceChildren(createLinearSvgIcon(themePaths, { size: 18, strokeWidth: 1.8 }));
    }
    if (this._dom.authThemeToggleBtn) {
      this._dom.authThemeToggleBtn.setAttribute('aria-label', ariaText);
      this._dom.authThemeToggleBtn.setAttribute('title', 'Alternar tema claro/escuro');
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#111113' : '#F5F6F4');
    }

    if (persist) {
      this._repo.saveSettings({
        theme: this._theme,
        budget: this._list.budget,
        activeListId: this._activeListMeta ? this._activeListMeta.id : null
      });
    }

    if (this._dashboard) {
      this._dashboard.setTheme(this._theme);
    }

    this._syncDrawerState();
  }

  _bindEvents() {
    this._dom.themeToggleBtn.addEventListener('click', () => {
      this._applyTheme(this._theme === 'dark' ? 'light' : 'dark', true);
    });

    if (this._dom.backDashboardBtn) {
      this._dom.backDashboardBtn.addEventListener('click', () => {
        this._openDashboard();
      });
    }

    if (this._dom.authThemeToggleBtn) {
      this._dom.authThemeToggleBtn.addEventListener('click', () => {
        this._applyTheme(this._theme === 'dark' ? 'light' : 'dark', true);
      });
    }

    this._dom.addForm.addEventListener('submit', (event) => this._handleAddSubmit(event));

    // Busca
    this._dom.searchInput.addEventListener('input', () => {
      const value = this._dom.searchInput.value;
      this._list.setSearchQuery(value);
      this._dom.clearSearchBtn.hidden = value.length === 0;
      this._renderList();
    });

    this._dom.clearSearchBtn.addEventListener('click', () => {
      this._dom.searchInput.value = '';
      this._dom.clearSearchBtn.hidden = true;
      this._list.setSearchQuery('');
      this._renderList();
      this._dom.searchInput.focus();
    });

    // Filtros
    this._dom.filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this._list.setFilter(btn.dataset.filter);
        this._renderFilters();
        this._renderList();
      });
    });

    this._dom.categoryFilterSelect.addEventListener('change', () => {
      this._list.setCategoryFilter(this._dom.categoryFilterSelect.value);
      this._renderList();
    });

    // Ações em lote e exportação
    this._dom.clearDoneBtn.addEventListener('click', () => this._requestClearDone());
    this._dom.clearAllBtn.addEventListener('click', () => this._requestClearAll());
    this._dom.shareBtn.addEventListener('click', () => this._handleShare());
    this._dom.pdfBtn.addEventListener('click', () => this._handlePdf());

    // Modal de edição
    this._dom.editForm.addEventListener('submit', (event) => this._handleEditSubmit(event));
    this._dom.editCancelBtn.addEventListener('click', () => this._closeModal(this._dom.editModal));
    this._dom.editModal.addEventListener('click', (event) => {
      if (event.target === this._dom.editModal) this._closeModal(this._dom.editModal);
    });

    // Modal de orçamento
    this._dom.budgetBtn.addEventListener('click', () => this._openBudgetModal());
    this._dom.budgetForm.addEventListener('submit', (event) => this._handleBudgetSubmit(event));
    this._dom.budgetClearBtn.addEventListener('click', () => this._handleBudgetClear());
    this._dom.budgetCancelBtn.addEventListener('click', () => this._closeModal(this._dom.budgetModal));
    this._dom.budgetModal.addEventListener('click', (event) => {
      if (event.target === this._dom.budgetModal) this._closeModal(this._dom.budgetModal);
    });

    // Modal de confirmação
    this._dom.confirmCancelBtn.addEventListener('click', () => this._closeConfirmModal());
    this._dom.confirmAcceptBtn.addEventListener('click', () => this._executeConfirmAction());
    this._dom.confirmModal.addEventListener('click', (event) => {
      if (event.target === this._dom.confirmModal) this._closeConfirmModal();
    });

    // Modal de listas
    this._dom.listsTabOwn.addEventListener('click', () => {
      this._listsTab = 'own';
      this._renderListsModal();
    });
    this._dom.listsTabShared.addEventListener('click', () => {
      this._listsTab = 'shared';
      this._renderListsModal();
    });
    this._dom.newListForm.addEventListener('submit', (event) => this._handleCreateList(event));
    this._dom.listsCloseBtn.addEventListener('click', () => this._closeModal(this._dom.listsModal));
    this._dom.listsModal.addEventListener('click', (event) => {
      if (event.target === this._dom.listsModal) this._closeModal(this._dom.listsModal);
    });

    // Modal de compartilhamento & permissões
    this._dom.inviteRoleSelect.addEventListener('change', () => this._updateInviteRoleHint());
    this._dom.inviteForm.addEventListener('submit', (event) => this._handleCreateInvite(event));
    this._dom.inviteCopyBtn.addEventListener('click', () => this._copyInviteLink());
    this._dom.shareOpenAuthBtn.addEventListener('click', () => {
      this._closeModal(this._dom.shareModal);
      this._openAuthModal('signin');
    });
    this._dom.shareCloseBtn.addEventListener('click', () => this._closeModal(this._dom.shareModal));
    this._dom.shareModal.addEventListener('click', (event) => {
      if (event.target === this._dom.shareModal) this._closeModal(this._dom.shareModal);
    });

    // Tela de autenticação
    this._dom.authGoogleBtn.addEventListener('click', () => this._handleGoogleAuth());
    this._dom.authForgotBtn.addEventListener('click', () => this._handleForgotPassword());
    this._dom.authSwitchModeBtn.addEventListener('click', () => {
      this._setAuthMode(this._authMode === 'signin' ? 'signup' : 'signin');
      this._showAuthFeedback('');
    });
    this._dom.authTogglePasswordBtn.addEventListener('click', () => {
      this._authPasswordVisible = !this._authPasswordVisible;
      this._dom.authPasswordInput.type = this._authPasswordVisible ? 'text' : 'password';
      this._renderPasswordToggleIcon();
    });
    this._dom.authForm.addEventListener('submit', (event) => this._handleAuthSubmit(event));
    this._dom.authCancelBtn.addEventListener('click', () => {
      if (!this._repo.isCloudConfigured()) {
        this._showAppShell();
      }
    });

    // Modal de redefinição de senha
    this._dom.recoveryForm.addEventListener('submit', (event) => this._handleRecoverySubmit(event));
    this._dom.recoveryCancelBtn.addEventListener('click', () => this._closeModal(this._dom.recoveryModal));
    this._dom.recoveryModal.addEventListener('click', (event) => {
      if (event.target === this._dom.recoveryModal) this._closeModal(this._dom.recoveryModal);
    });

    // Modal Calculadora Kg/L
    this._dom.compareForm.addEventListener('submit', (event) => this._handleCompareSubmit(event));
    this._dom.compareCloseBtn.addEventListener('click', () => this._closeModal(this._dom.compareModal));
    this._dom.compareModal.addEventListener('click', (event) => {
      if (event.target === this._dom.compareModal) this._closeModal(this._dom.compareModal);
    });

    // Modal Gerador de Churrasco & Rateio
    this._dom.bbqForm.addEventListener('submit', (event) => this._handleBbqGenerate(event));
    this._dom.bbqUpdatePayersBtn.addEventListener('click', () => this._handleBbqUpdatePayers());
    this._dom.bbqCloseBtn.addEventListener('click', () => this._closeModal(this._dom.bbqModal));
    this._dom.bbqModal.addEventListener('click', (event) => {
      if (event.target === this._dom.bbqModal) this._closeModal(this._dom.bbqModal);
    });

    // Modal Radar "Perto de mim"
    this._dom.nearbySearchBtn.addEventListener('click', () => this._handleNearbySearch());
    this._dom.nearbyCloseBtn.addEventListener('click', () => this._closeModal(this._dom.nearbyModal));
    this._dom.nearbyModal.addEventListener('click', (event) => {
      if (event.target === this._dom.nearbyModal) this._closeModal(this._dom.nearbyModal);
    });

    // Modal Consulta EAN / Referência Online
    this._dom.addLookupBtn.addEventListener('click', () => this._openLookupModal('add'));
    this._dom.editLookupBtn.addEventListener('click', () => this._openLookupModal('edit'));
    this._dom.lookupForm.addEventListener('submit', (event) => this._handleLookupSubmit(event));
    this._dom.lookupCloseBtn.addEventListener('click', () => this._closeModal(this._dom.lookupModal));
    this._dom.lookupModal.addEventListener('click', (event) => {
      if (event.target === this._dom.lookupModal) this._closeModal(this._dom.lookupModal);
    });

    // Modal Importar Lista por Texto
    if (this._dom.checklistImportBtn) {
      this._dom.checklistImportBtn.addEventListener('click', () => this._openImportModal('append-current'));
    }
    if (this._dom.importTextInput) {
      this._dom.importTextInput.addEventListener('input', () => this._updateImportPreview());
    }
    if (this._dom.importListTypeSelect) {
      this._dom.importListTypeSelect.addEventListener('change', () => {
        this._importTypeManuallyChanged = true;
        this._updateImportPreview();
      });
    }
    if (this._dom.importTextForm) {
      this._dom.importTextForm.addEventListener('submit', (event) => this._handleImportSubmit(event));
    }
    if (this._dom.importCancelBtn) {
      this._dom.importCancelBtn.addEventListener('click', () => this._closeModal(this._dom.importTextModal));
    }
    if (this._dom.importTextModal) {
      this._dom.importTextModal.addEventListener('click', (event) => {
        if (event.target === this._dom.importTextModal) this._closeModal(this._dom.importTextModal);
      });
    }

    // Escape fecha modais abertos
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      [
        this._dom.editModal,
        this._dom.budgetModal,
        this._dom.confirmModal,
        this._dom.listsModal,
        this._dom.shareModal,
        this._dom.recoveryModal,
        this._dom.compareModal,
        this._dom.bbqModal,
        this._dom.nearbyModal,
        this._dom.lookupModal,
        this._dom.importTextModal
      ].forEach((modal) => {
        if (modal && !modal.hidden) this._closeModal(modal);
      });
    });
  }

  _closeModal(modalEl) {
    if (!modalEl) return;
    modalEl.hidden = true;
    if (modalEl === this._dom.editModal) {
      this._editingItemId = null;
    }
  }

  // =========================================================================
  // Painel Principal ↔ Checklist (Navegação, Carga Consolidada e Duplicação)
  // =========================================================================

  _setActiveView(viewName) {
    this._currentView = viewName === 'checklist' ? 'checklist' : 'dashboard';
    const isDashboard = this._currentView === 'dashboard';
    if (this._dom.dashboardView) this._dom.dashboardView.hidden = !isDashboard;
    if (this._dom.checklistView) this._dom.checklistView.hidden = isDashboard;
  }

  async _openDashboard() {
    this._unsubscribeRealtime();
    this._setActiveView('dashboard');

    try {
      const data = await this._repo.getDashboardData();
      this._lists = Array.isArray(data.lists) ? data.lists : [];

      if (this._lists.length > 0 && !this._activeListMeta) {
        const settings = this._repo.loadSettings();
        const preferred = this._lists.find((l) => l.id === settings.activeListId) || this._lists[0];
        this._activeListMeta = preferred;
        this._permissions = ListPermissions.fromRole(preferred.role);
      }

      if (this._dashboard) {
        this._dashboard.update({
          lists: this._lists,
          itemsByListId: data.itemsByListId || {},
          user: this._repo.getCurrentUser()
        });
      }

      this._syncDrawerState('dashboard');
    } catch (error) {
      console.error('Erro ao carregar dados do Painel Principal:', error);
      this.showToast(error.message || 'Erro ao carregar o Painel Principal.', 'error');
    }
  }

  async _openListFromDashboard(listId) {
    try {
      if (!this._lists.find((l) => l.id === listId)) {
        this._lists = await this._repo.getLists();
      }
      await this._selectList(listId);
    } catch (error) {
      console.error('Erro ao abrir lista do painel:', error);
      this.showToast(error.message || 'Não foi possível abrir esta lista.', 'error');
    }
  }

  async _handleDuplicateList(sourceListId, sourceName) {
    try {
      const duplicated = await this._repo.duplicateList(sourceListId);
      await this._reloadListsAndActive(duplicated.id);
      this.showToast(`Lista "${duplicated.name}" duplicada e pronta para uso!`, 'success');
    } catch (error) {
      console.error(`Erro ao duplicar lista "${sourceName}":`, error);
      this.showToast(error.message || 'Não foi possível duplicar a lista.', 'error');
    }
  }

  async _openNewListCreation() {
    this._listsTab = 'own';
    await this._openListsModal();
    if (this._dom.newListNameInput) {
      this._dom.newListNameInput.focus();
    }
  }

  async _reloadListsAndActive(preferredListId = null) {
    try {
      this._lists = await this._repo.getLists();
      if (this._lists.length === 0) {
        const created = await this._repo.createList({ name: 'Compras do Mês' });
        this._lists = [created];
      }

      const target = this._lists.find((l) => l.id === preferredListId)
        || (this._activeListMeta && this._lists.find((l) => l.id === this._activeListMeta.id))
        || this._lists[0];

      await this._selectList(target.id);
    } catch (error) {
      console.error('Erro ao carregar listas:', error);
      this.showToast(error.message || 'Erro ao carregar listas.', 'error');
    }
  }

  async _selectList(listId) {
    const meta = this._lists.find((l) => l.id === listId);
    if (!meta) return;

    this._setActiveView('checklist');
    this._unsubscribeRealtime();
    this._activeListMeta = meta;
    this._permissions = ListPermissions.fromRole(meta.role);

    this._repo.saveSettings({
      theme: this._theme,
      budget: meta.budget,
      activeListId: meta.id
    });

    const { items, migrated, recoveredFromError } = await this._repo.loadListItems(meta.id);
    this._list = new ShoppingList(items, meta.budget, {
      listType: meta.listType || DEFAULT_LIST_TYPE,
      metadata: meta.metadata || {}
    });
    this._syncStrategyControls(this._list.strategy);

    this._unsubscribeRealtime = this._repo.subscribeToList(meta.id, async () => {
      try {
        const refreshed = await this._repo.loadListItems(meta.id);
        this._list = new ShoppingList(refreshed.items, this._activeListMeta.budget, {
          listType: this._activeListMeta.listType || DEFAULT_LIST_TYPE,
          metadata: this._activeListMeta.metadata || {}
        });
        this.render();
      } catch (error) {
        console.warn('Falha ao atualizar lista via Realtime:', error);
      }
    });

    this.render();

    if (recoveredFromError) {
      this.showToast('Dados locais corrompidos foram ignorados com segurança.', 'warning');
    } else if (migrated) {
      this.showToast('Sua lista anterior foi migrada para o formato multi-lista.', 'info');
    }
  }

  _clearInviteParamFromUrl() {
    if (typeof window === 'undefined' || !window.history || !window.location) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignora caso URL não possa ser reescrita
    }
  }

  async _handleIncomingInvite(token) {
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!cleanToken) return;

    this._pendingInviteToken = cleanToken;

    if (this._repo.isAuthenticated()) {
      await this._redeemPendingInvite();
      return;
    }

    this._openAuthModal('signup');
  }

  async _redeemPendingInvite() {
    if (!this._pendingInviteToken || !this._repo.isAuthenticated()) return;

    const token = this._pendingInviteToken;
    this._pendingInviteToken = null;
    this._clearInviteParamFromUrl();

    try {
      const accepted = await this._repo.acceptInvite(token);
      this.showToast(
        `Convite aceito! Você entrou em "${accepted.listName}" como ${ROLE_LABELS[accepted.role]}.`,
        'success'
      );
      await this._reloadListsAndActive(accepted.listId);
    } catch (error) {
      console.error('Erro ao aceitar convite:', error);
      this.showToast(error.message || 'Não foi possível aceitar o convite.', 'error');
    }
  }

  // =========================================================================
  // Navegação do Drawer Lateral
  // =========================================================================

  async _handleDrawerNavigate(action) {
    if (action === 'dashboard') {
      await this._openDashboard();
      return;
    }
    if (action === 'checklist') {
      if (this._currentView === 'dashboard') {
        const targetId = this._activeListMeta?.id || this._lists[0]?.id || null;
        if (targetId) {
          await this._selectList(targetId);
        } else {
          await this._reloadListsAndActive();
        }
      } else {
        this._syncDrawerState('checklist');
      }
      return;
    }
    if (action === 'my-lists') {
      this._listsTab = 'own';
      this._openListsModal();
      return;
    }
    if (action === 'shared-lists') {
      this._listsTab = 'shared';
      this._openListsModal();
      return;
    }
    if (action === 'permissions') {
      this._openShareModal();
      return;
    }
    if (action === 'budget') {
      this._openBudgetModal();
      return;
    }
    if (action === 'unit-compare') {
      this._openCompareModal();
      return;
    }
    if (action === 'bbq-calc') {
      this._openBbqModal();
      return;
    }
    if (action === 'nearby-places') {
      this._openNearbyModal();
    }
  }

  async _handleToggleWakeLock() {
    if (!this._wakeLock.isSupported) {
      this.showToast('Seu navegador não suporta manter a tela acesa automaticamente.', 'info');
      return;
    }
    const active = await this._wakeLock.toggle();
    this._syncDrawerState();
    this.showToast(
      active ? 'Tela mantida acesa durante as compras.' : 'Modo manter tela acesa desativado.',
      'info'
    );
  }

  async _handleDrawerAuthAction() {
    if (this._repo.isAuthenticated()) {
      const isCloud = this._repo.isCloudConfigured();
      this._openConfirmModal({
        title: 'Sair da conta',
        message: isCloud
          ? 'Deseja desconectar sua conta?'
          : 'Deseja desconectar sua conta e retornar ao Modo Local?',
        confirmLabel: 'Sair',
        onConfirm: async () => {
          this._unsubscribeRealtime();
          await this._repo.signOut();
          this._lists = [];
          this._activeListMeta = null;
          this._list = new ShoppingList();

          if (isCloud) {
            this._closeAllModals();
            this._showAuthScreen('signin');
            this._showAuthFeedback('Sessão encerrada com sucesso.', 'success');
            this.showToast('Sessão encerrada.', 'info');
          } else {
            this.showToast('Sessão encerrada. Você está no Modo Local.', 'info');
            await this._openDashboard();
          }
        }
      });
      return;
    }

    this._openAuthModal('signin');
  }

  _syncDrawerState(activeSection) {
    if (!this._drawer) return;
    const resolvedSection = activeSection || (this._currentView === 'dashboard' ? 'dashboard' : 'checklist');
    const ownListsCount = this._lists.filter((l) => !l.isShared).length;
    const sharedListsCount = this._lists.filter((l) => l.isShared).length;

    this._drawer.update({
      user: this._repo.getCurrentUser(),
      permissions: this._permissions,
      strategy: this._list.strategy,
      theme: this._theme,
      ownListsCount,
      sharedListsCount,
      wakeLockActive: this._wakeLock.isActive,
      wakeLockSupported: this._wakeLock.isSupported,
      activeSection: resolvedSection
    });
  }

  // =========================================================================
  // CRUD de Itens (Respeitando RBAC)
  // =========================================================================

  async _handleAddSubmit(event) {
    event.preventDefault();
    if (!this._permissions.canEditItems) {
      this.showToast('Modo somente leitura: você não tem permissão para adicionar itens.', 'warning');
      return;
    }

    try {
      const draft = new ShoppingItem(
        {
          desc: this._dom.descInput.value,
          qtd: this._dom.qtdInput.value,
          unit: this._dom.unitSelect.value,
          price: this._dom.priceInput.value,
          category: this._dom.categorySelect.value
        },
        this._list.listType
      );

      const persisted = await this._repo.addListItem(this._activeListMeta.id, draft);
      this._list.addItem(persisted || draft);

      this._dom.descInput.value = '';
      this._dom.qtdInput.value = '1';
      this._dom.priceInput.value = '';
      this._dom.descInput.focus();

      this.render();
      this.showToast(`"${(persisted || draft).desc}" adicionado à lista.`, 'success');
    } catch (error) {
      this.showToast(error.message || 'Não foi possível salvar o item. Verifique sua conexão.', 'error');
    }
  }

  _openEditModal(item) {
    if (!this._permissions.canEditItems) return;

    this._editingItemId = item.id;
    this._dom.editDesc.value = item.desc;
    this._dom.editCategory.value = item.category;
    this._dom.editQtd.value = String(item.qtd);
    this._dom.editUnit.value = item.unit;
    this._dom.editPrice.value = item.price > 0 ? String(item.price) : '';

    this._dom.editModal.hidden = false;
    this._dom.editPrice.focus();
  }

  async _handleEditSubmit(event) {
    event.preventDefault();
    if (!this._editingItemId || !this._permissions.canEditItems) return;

    const existing = this._list.getById(this._editingItemId);
    if (!existing) return;

    try {
      const candidate = new ShoppingItem(
        {
          ...existing.toJSON(),
          desc: this._dom.editDesc.value,
          category: this._dom.editCategory.value,
          qtd: this._dom.editQtd.value,
          unit: this._dom.editUnit.value,
          price: this._dom.editPrice.value
        },
        this._list.listType
      );

      const persisted = await this._repo.updateListItem(this._activeListMeta.id, candidate);
      const finalData = persisted || candidate;
      this._list.updateItem(this._editingItemId, {
        desc: finalData.desc,
        category: finalData.category,
        qtd: finalData.qtd,
        unit: finalData.unit,
        price: finalData.price
      });

      this._closeModal(this._dom.editModal);
      this.render();
      this.showToast(`"${finalData.desc}" atualizado.`, 'success');
    } catch (error) {
      this.showToast(error.message || 'Erro ao salvar alterações do item.', 'error');
    }
  }

  async _handleToggleItem(item) {
    if (!this._permissions.canEditItems) return;

    const previousSnapshot = item.toJSON();
    try {
      const toggled = this._list.toggleItem(item.id);
      if (!toggled) return;
      await this._repo.updateListItem(this._activeListMeta.id, toggled);
      this.render();
    } catch (error) {
      // Reverte estado local em caso de falha na persistência remota
      const current = this._list.getById(item.id);
      if (current) {
        current.update({
          done: previousSnapshot.done,
          metadata: previousSnapshot.metadata || {}
        });
      }
      this.render();
      this.showToast(error.message || 'Não foi possível salvar a alteração do item.', 'error');
    }
  }

  _requestRemoveItem(item) {
    if (!this._permissions.canEditItems) return;

    this._openConfirmModal({
      title: 'Remover item',
      message: `Deseja remover "${item.desc}" da lista?`,
      confirmLabel: 'Remover',
      onConfirm: async () => {
        try {
          await this._repo.removeListItem(this._activeListMeta.id, item.id);
          this._list.removeItem(item.id);
          this.render();
          this.showToast(`"${item.desc}" removido.`, 'info');
        } catch (error) {
          this.showToast(error.message || 'Erro ao remover item.', 'error');
        }
      }
    });
  }

  _requestClearDone() {
    if (!this._permissions.canEditItems) return;
    const { doneCount } = this._list.getTotals();
    if (doneCount === 0) return;

    this._openConfirmModal({
      title: 'Limpar itens no carrinho',
      message: `Remover ${doneCount} ${doneCount === 1 ? 'item marcado' : 'itens marcados'} como concluídos?`,
      confirmLabel: 'Limpar carrinho',
      onConfirm: async () => {
        try {
          await this._repo.clearDoneItems(this._activeListMeta.id);
          const removed = this._list.clearDone();
          this.render();
          this.showToast(`${removed} ${removed === 1 ? 'item removido' : 'itens removidos'}.`, 'info');
        } catch (error) {
          this.showToast(error.message || 'Erro ao limpar itens concluídos.', 'error');
        }
      }
    });
  }

  _requestClearAll() {
    if (!this._permissions.canEditSettings || this._list.isEmpty) return;

    this._openConfirmModal({
      title: 'Limpar toda a lista',
      message: 'Todos os itens desta lista serão removidos permanentemente. Deseja continuar?',
      confirmLabel: 'Limpar tudo',
      onConfirm: async () => {
        try {
          await this._repo.clearAllItems(this._activeListMeta.id);
          this._list.clearAll();
          this.render();
          this.showToast('Lista limpa com sucesso.', 'info');
        } catch (error) {
          this.showToast(error.message || 'Erro ao limpar lista.', 'error');
        }
      }
    });
  }

  // =========================================================================
  // Orçamento
  // =========================================================================

  _openBudgetModal() {
    if (!this._permissions.canEditSettings) {
      this.showToast('Apenas proprietários e administradores podem editar o orçamento.', 'warning');
      return;
    }

    const currentBudget = this._list.budget;
    this._dom.budgetInput.value = currentBudget ? String(currentBudget) : '';
    this._dom.budgetClearBtn.hidden = !currentBudget;
    this._dom.budgetModal.hidden = false;
    this._dom.budgetInput.focus();
  }

  async _handleBudgetSubmit(event) {
    event.preventDefault();
    if (!this._permissions.canEditSettings) return;

    const previousBudget = this._list.budget;
    try {
      this._list.setBudget(this._dom.budgetInput.value);
      const nextBudget = this._list.budget;
      await this._repo.updateList(this._activeListMeta.id, { budget: nextBudget });
      this._activeListMeta.budget = nextBudget;
      this._repo.saveSettings({
        theme: this._theme,
        budget: nextBudget,
        activeListId: this._activeListMeta.id
      });
      this._closeModal(this._dom.budgetModal);
      this._renderSummary();
      this.showToast(
        nextBudget ? `Orçamento definido em ${formatCurrency(nextBudget)}.` : 'Orçamento removido.',
        'success'
      );
    } catch (error) {
      this._list.setBudget(previousBudget);
      this.showToast(error.message || 'Valor de orçamento inválido.', 'error');
    }
  }

  async _handleBudgetClear() {
    if (!this._permissions.canEditSettings) return;
    try {
      await this._repo.updateList(this._activeListMeta.id, { budget: null });
      this._list.setBudget(null);
      this._activeListMeta.budget = null;
      this._closeModal(this._dom.budgetModal);
      this._renderSummary();
      this.showToast('Orçamento removido.', 'info');
    } catch (error) {
      this.showToast(error.message || 'Erro ao remover orçamento.', 'error');
    }
  }

  // =========================================================================
  // Modal de Múltiplas Listas (Minhas Listas / Compartilhadas Comigo)
  // =========================================================================

  async _openListsModal() {
    try {
      this._lists = await this._repo.getLists();
    } catch (error) {
      console.warn('Não foi possível atualizar a lista de listas:', error);
    }
    this._renderListsModal();
    this._dom.listsModal.hidden = false;
  }

  _renderListsModal() {
    const isOwnTab = this._listsTab === 'own';
    this._dom.listsTabOwn.classList.toggle('active', isOwnTab);
    this._dom.listsTabShared.classList.toggle('active', !isOwnTab);
    this._dom.newListForm.hidden = !isOwnTab;

    const filtered = this._lists.filter((l) => (isOwnTab ? !l.isShared : l.isShared));
    this._dom.listsContainer.replaceChildren();

    if (filtered.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'modal-empty';
      empty.textContent = isOwnTab
        ? 'Nenhuma lista própria criada ainda.'
        : 'Nenhuma lista compartilhada com você no momento.';
      this._dom.listsContainer.appendChild(empty);
      return;
    }

    filtered.forEach((listMeta) => {
      const row = document.createElement('div');
      const isActive = this._activeListMeta && listMeta.id === this._activeListMeta.id;
      row.className = isActive ? 'list-picker-row is-active' : 'list-picker-row';

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'list-picker-main';

      const titleWrap = document.createElement('span');
      titleWrap.className = 'list-picker-title-wrap';

      const nameEl = document.createElement('strong');
      const listStrategy = getListStrategy(listMeta.listType || DEFAULT_LIST_TYPE);
      nameEl.textContent = listMeta.name;

      const typePill = document.createElement('span');
      typePill.className = 'list-type-pill';
      typePill.textContent = listStrategy.label;

      titleWrap.append(nameEl, typePill);

      const roleBadge = document.createElement('span');
      const perms = ListPermissions.fromRole(listMeta.role);
      roleBadge.className = `role-badge role-${perms.role}`;
      roleBadge.textContent = perms.label;

      selectBtn.append(titleWrap, roleBadge);
      selectBtn.addEventListener('click', async () => {
        this._closeModal(this._dom.listsModal);
        await this._selectList(listMeta.id);
        this.showToast(`Lista ativa: "${listMeta.name}".`, 'info');
      });

      row.appendChild(selectBtn);

      if (perms.canDeleteList && this._lists.filter((l) => !l.isShared).length > 1) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-icon btn-del';
        delBtn.appendChild(createLinearSvgIcon(UI_ICONS.trash, { size: 16, strokeWidth: 1.8 }));
        delBtn.setAttribute('aria-label', `Excluir lista ${listMeta.name}`);
        delBtn.setAttribute('title', `Excluir lista ${listMeta.name}`);
        delBtn.addEventListener('click', () => {
          this._closeModal(this._dom.listsModal);
          this._openConfirmModal({
            title: 'Excluir lista',
            message: `Excluir "${listMeta.name}" e todos os seus itens permanentemente?`,
            confirmLabel: 'Excluir lista',
            onConfirm: async () => {
              try {
                await this._repo.deleteList(listMeta.id);
                this.showToast(`Lista "${listMeta.name}" excluída.`, 'info');
                await this._reloadListsAndActive();
              } catch (error) {
                this.showToast(error.message || 'Erro ao excluir lista.', 'error');
              }
            }
          });
        });
        row.appendChild(delBtn);
      }

      this._dom.listsContainer.appendChild(row);
    });
  }

  async _handleCreateList(event) {
    event.preventDefault();
    const name = this._dom.newListNameInput.value.trim();
    const listType = this._dom.newListTypeSelect ? this._dom.newListTypeSelect.value : DEFAULT_LIST_TYPE;
    if (!name) {
      this.showToast('Informe o nome da nova lista.', 'error');
      return;
    }

    try {
      const created = await this._repo.createList({ name, listType });
      this._dom.newListNameInput.value = '';
      this._closeModal(this._dom.listsModal);
      await this._reloadListsAndActive(created.id);
      this.showToast(`Lista "${created.name}" criada com sucesso!`, 'success');
    } catch (error) {
      this.showToast(error.message || 'Erro ao criar nova lista.', 'error');
    }
  }

  // =========================================================================
  // Ferramentas Determinísticas (Calculadora Kg/L & Gerador de Churrasco)
  // =========================================================================

  _openCompareModal() {
    this._dom.compareResult.hidden = true;
    this._dom.compareResult.replaceChildren();
    this._dom.compareModal.hidden = false;
    this._dom.cmpAPrice.focus();
  }

  _handleCompareSubmit(event) {
    event.preventDefault();
    try {
      const comparison = UnitPriceComparator.compare([
        {
          label: 'Opção A',
          price: this._dom.cmpAPrice.value,
          quantity: this._dom.cmpAQty.value,
          unit: this._dom.cmpAUnit.value
        },
        {
          label: 'Opção B',
          price: this._dom.cmpBPrice.value,
          quantity: this._dom.cmpBQty.value,
          unit: this._dom.cmpBUnit.value
        }
      ]);

      const container = this._dom.compareResult;
      container.replaceChildren();

      const headline = document.createElement('strong');
      headline.className = 'price-value';
      headline.textContent = comparison.savingsPercent > 0
        ? `Melhor escolha: ${comparison.bestOption.label} (${formatCurrency(comparison.bestOption.unitPrice)}/${comparison.baseUnitLabel}) — economia de ${comparison.savingsPercent}%`
        : `Empate técnico: ambas custam ${formatCurrency(comparison.bestOption.unitPrice)}/${comparison.baseUnitLabel}`;

      container.appendChild(headline);

      comparison.results.forEach((entry) => {
        const line = document.createElement('span');
        line.className = 'price-value';
        line.textContent = `${entry.isBest ? 'Melhor opção — ' : ''}${entry.label}: ${formatCurrency(entry.unitPrice)}/${comparison.baseUnitLabel} (${formatCurrency(entry.price)} por ${formatQuantity(entry.quantity)} ${entry.unit})`;
        container.appendChild(line);
      });

      container.hidden = false;
    } catch (error) {
      this.showToast(error.message || 'Verifique os valores para comparação.', 'error');
    }
  }

  _openBbqModal() {
    const savedBbq = this._activeListMeta?.metadata?.bbq || {};
    this._dom.bbqAdults.value = String(savedBbq.adults || savedBbq.payers || 6);
    this._dom.bbqChildren.value = String(savedBbq.children ?? 2);
    this._dom.bbqDrinkers.value = String(savedBbq.drinkers ?? 4);
    this._dom.bbqHours.value = String(savedBbq.durationHours ?? 4);

    const totals = this._list.getTotals();
    const payers = Number(this._dom.bbqAdults.value) || 1;
    if (totals.grandTotal > 0) {
      const split = BbqCalculator.calculateSplit(totals.grandTotal, payers);
      this._dom.bbqSplitPreview.textContent = `Rateio atual (${split.payers} pagantes): ${formatCurrency(split.perPerson)} por pessoa sobre ${formatCurrency(split.totalAmount)}.`;
      this._dom.bbqSplitPreview.hidden = false;
    } else {
      this._dom.bbqSplitPreview.hidden = true;
    }

    this._dom.bbqModal.hidden = false;
    this._dom.bbqAdults.focus();
  }

  async _handleBbqUpdatePayers() {
    if (!this._permissions.canEditSettings) {
      this.showToast('Apenas proprietários e administradores podem atualizar o rateio.', 'warning');
      return;
    }
    try {
      const adults = Math.floor(Number(this._dom.bbqAdults.value));
      const split = BbqCalculator.calculateSplit(this._list.getTotals().grandTotal, adults);
      const nextMetadata = {
        ...(this._activeListMeta.metadata || {}),
        bbq: {
          ...(this._activeListMeta.metadata?.bbq || {}),
          adults,
          payers: split.payers
        }
      };
      await this._repo.updateList(this._activeListMeta.id, { metadata: nextMetadata });
      this._activeListMeta.metadata = nextMetadata;
      this._list.setMetadata(nextMetadata);
      this._closeModal(this._dom.bbqModal);
      this.render();
      this.showToast(`Rateio atualizado para ${split.payers} pagantes (${formatCurrency(split.perPerson)}/pessoa).`, 'success');
    } catch (error) {
      this.showToast(error.message || 'Erro ao atualizar rateio.', 'error');
    }
  }

  async _handleBbqGenerate(event) {
    event.preventDefault();
    if (!this._permissions.canEditItems) {
      this.showToast('Modo somente leitura: você não tem permissão para gerar itens.', 'warning');
      return;
    }

    try {
      const plan = BbqCalculator.calculate({
        adults: this._dom.bbqAdults.value,
        children: this._dom.bbqChildren.value,
        drinkers: this._dom.bbqDrinkers.value,
        durationHours: this._dom.bbqHours.value
      });

      const nextMetadata = {
        ...(this._activeListMeta.metadata || {}),
        bbq: {
          adults: plan.summary.adults,
          children: plan.summary.children,
          drinkers: plan.summary.drinkers,
          payers: plan.summary.payers,
          durationHours: Number(this._dom.bbqHours.value) || 4
        }
      };

      if (this._permissions.canEditSettings) {
        await this._repo.updateList(this._activeListMeta.id, { metadata: nextMetadata });
        this._activeListMeta.metadata = nextMetadata;
        this._list.setMetadata(nextMetadata);
      }

      for (const itemData of plan.items) {
        const draft = new ShoppingItem(itemData, this._list.listType);
        const persisted = await this._repo.addListItem(this._activeListMeta.id, draft);
        this._list.addItem(persisted || draft);
      }

      this._closeModal(this._dom.bbqModal);
      this.render();
      this.showToast(
        `${plan.items.length} itens de churrasco gerados (${plan.summary.totalMeatKg} kg de carnes para ${plan.summary.totalPeople} pessoas).`,
        'success'
      );
    } catch (error) {
      this.showToast(error.message || 'Erro ao gerar itens do churrasco.', 'error');
    }
  }

  // =========================================================================
  // Inteligência (Radar "Perto de mim" + Busca Referência Online / EAN)
  // =========================================================================

  _openNearbyModal() {
    const strategy = this._list.strategy;
    this._dom.nearbySubtitle.textContent = `Buscando estabelecimentos próximos para sua lista de ${strategy.label}.`;
    this._dom.nearbyResults.replaceChildren();
    this._dom.nearbyResults.hidden = true;
    this._dom.nearbyModal.hidden = false;
    this._dom.nearbySearchBtn.focus();
  }

  async _handleNearbySearch() {
    try {
      this._dom.nearbySearchBtn.disabled = true;
      this._dom.nearbySearchBtn.textContent = 'Buscando estabelecimentos...';

      const result = await this._intelligence.findNearbyPlaces({
        listType: this._list.listType
      });

      const container = this._dom.nearbyResults;
      container.replaceChildren();

      if (!result.ok) {
        const msg = document.createElement('p');
        msg.className = 'modal-empty';
        msg.textContent = result.message || 'Não foi possível localizar estabelecimentos.';
        container.appendChild(msg);
        container.hidden = false;
        return;
      }

      if (result.places.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'modal-empty';
        empty.textContent = 'Nenhum estabelecimento encontrado num raio de 3 km para esta região.';
        container.appendChild(empty);
        container.hidden = false;
        return;
      }

      result.places.forEach((place) => {
        const card = document.createElement('div');
        card.className = 'nearby-card';

        const top = document.createElement('div');
        top.className = 'nearby-card-top';

        const name = document.createElement('strong');
        name.textContent = place.name;
        top.appendChild(name);

        if (typeof place.openNow === 'boolean') {
          const badge = document.createElement('span');
          badge.className = place.openNow ? 'open-badge' : 'open-badge is-closed';
          badge.textContent = place.openNow ? 'Aberto agora' : 'Fechado';
          top.appendChild(badge);
        }

        const addr = document.createElement('span');
        addr.className = 'nearby-card-address';
        addr.textContent = place.address || 'Localização aproximada';

        const link = document.createElement('a');
        link.className = 'external-link';
        link.href = buildSafeMapsUrl(place);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Abrir no Google Maps ↗';

        card.append(top, addr, link);
        container.appendChild(card);
      });

      container.hidden = false;
    } catch (error) {
      this.showToast(error.message || 'Erro ao buscar locais próximos.', 'error');
    } finally {
      this._dom.nearbySearchBtn.disabled = false;
      this._dom.nearbySearchBtn.textContent = 'Localizar estabelecimentos próximos';
    }
  }

  _openLookupModal(target = 'add') {
    this._lookupTarget = target === 'edit' ? 'edit' : 'add';
    const currentText = this._lookupTarget === 'edit'
      ? this._dom.editDesc.value.trim()
      : this._dom.descInput.value.trim();

    this._dom.lookupInput.value = currentText;
    this._dom.lookupResults.replaceChildren();
    this._dom.lookupResults.hidden = true;
    this._dom.lookupModal.hidden = false;
    this._dom.lookupInput.focus();
  }

  _applyLookupData({ name, qty, unit, price }) {
    const isEdit = this._lookupTarget === 'edit';
    const descEl = isEdit ? this._dom.editDesc : this._dom.descInput;
    const qtdEl = isEdit ? this._dom.editQtd : this._dom.qtdInput;
    const unitEl = isEdit ? this._dom.editUnit : this._dom.unitSelect;
    const priceEl = isEdit ? this._dom.editPrice : this._dom.priceInput;

    if (name) descEl.value = name;
    if (Number.isFinite(qty) && qty > 0) qtdEl.value = String(qty);
    if (unit && this._list.strategy.units.includes(unit)) unitEl.value = unit;
    if (Number.isFinite(price) && price > 0 && this._list.strategy.showPrices) {
      priceEl.value = String(price);
    }

    this._closeModal(this._dom.lookupModal);
    this.showToast('Dados aplicados ao formulário.', 'success');
  }

  async _handleLookupSubmit(event) {
    event.preventDefault();
    const query = this._dom.lookupInput.value.trim();
    if (!query) {
      this.showToast('Digite um nome de produto ou código EAN.', 'warning');
      return;
    }

    try {
      this._dom.lookupSubmitBtn.disabled = true;
      this._dom.lookupSubmitBtn.textContent = 'Buscando...';

      const res = await this._intelligence.smartLookup(query);
      const container = this._dom.lookupResults;
      container.replaceChildren();

      if (!res.ok) {
        const msg = document.createElement('p');
        msg.className = 'modal-empty';
        msg.textContent = res.message || 'Não foi possível concluir a busca.';
        container.appendChild(msg);
        container.hidden = false;
        return;
      }

      if (res.mode === 'ean') {
        if (!res.found || !res.product) {
          const empty = document.createElement('p');
          empty.className = 'modal-empty';
          empty.textContent = `Nenhum produto encontrado para o código EAN ${res.ean}.`;
          container.appendChild(empty);
          container.hidden = false;
          return;
        }

        const card = document.createElement('div');
        card.className = 'lookup-offer-row';

        const title = document.createElement('strong');
        title.textContent = res.product.name;

        const meta = document.createElement('span');
        meta.className = 'nearby-card-address';
        meta.textContent = `Sugestão: ${res.product.suggestedQty} ${res.product.suggestedUnit}${res.product.quantityLabel ? ` (${res.product.quantityLabel})` : ''}`;

        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'btn-primary btn-sm';
        applyBtn.textContent = 'Preencher no item';
        applyBtn.addEventListener('click', () => {
          this._applyLookupData({
            name: res.product.name,
            qty: res.product.suggestedQty,
            unit: res.product.suggestedUnit
          });
        });

        card.append(title, meta, applyBtn);
        container.appendChild(card);
        container.hidden = false;
        return;
      }

      // Modo busca de preços / ofertas (Mercado Livre)
      if (!res.items || res.items.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'modal-empty';
        empty.textContent = 'Nenhuma oferta de referência encontrada para este termo.';
        container.appendChild(empty);
        container.hidden = false;
        return;
      }

      if (res.priceRange) {
        const rangeBox = document.createElement('div');
        rangeBox.className = 'info-box info-box-accent';

        const rangeText = document.createElement('span');
        rangeText.className = 'price-value';
        rangeText.textContent = `Faixa de referência: ${formatCurrency(res.priceRange.min)} a ${formatCurrency(res.priceRange.max)} (média ${formatCurrency(res.priceRange.avg)})`;

        rangeBox.appendChild(rangeText);

        if (this._list.strategy.showPrices) {
          const applyAvgBtn = document.createElement('button');
          applyAvgBtn.type = 'button';
          applyAvgBtn.className = 'btn-primary btn-sm';
          applyAvgBtn.textContent = `Usar preço médio (${formatCurrency(res.priceRange.avg)})`;
          applyAvgBtn.addEventListener('click', () => {
            this._applyLookupData({ price: res.priceRange.avg });
          });
          rangeBox.appendChild(applyAvgBtn);
        }

        container.appendChild(rangeBox);
      }

      res.items.forEach((offer) => {
        const row = document.createElement('div');
        row.className = 'lookup-offer-row';

        const top = document.createElement('div');
        top.className = 'lookup-offer-top';

        const title = document.createElement('strong');
        title.textContent = offer.title;

        const price = document.createElement('span');
        price.className = 'item-subtotal price-value';
        price.textContent = formatCurrency(offer.price);

        top.append(title, price);
        row.appendChild(top);

        const safeLink = sanitizeHttpsUrl(offer.permalink);
        if (safeLink) {
          const anchor = document.createElement('a');
          anchor.className = 'external-link';
          anchor.href = safeLink;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          anchor.textContent = 'Ver referência ↗';
          row.appendChild(anchor);
        }

        container.appendChild(row);
      });

      container.hidden = false;
    } catch (error) {
      this.showToast(error.message || 'Erro ao buscar referência online.', 'error');
    } finally {
      this._dom.lookupSubmitBtn.disabled = false;
      this._dom.lookupSubmitBtn.textContent = 'Buscar';
    }
  }

  // =========================================================================
  // Modal de Compartilhar & Permissões (RBAC)
  // =========================================================================

  _updateInviteRoleHint() {
    const selected = this._dom.inviteRoleSelect.value;
    this._dom.inviteRoleHint.textContent = ROLE_DESCRIPTIONS[selected] || '';
  }

  async _openShareModal() {
    if (!this._permissions.canManageMembers) {
      this.showToast('Apenas proprietários e administradores podem gerenciar permissões.', 'warning');
      return;
    }

    this._dom.shareListName.textContent = this._activeListMeta ? this._activeListMeta.name : '';
    this._dom.inviteResultBox.hidden = true;
    this._dom.inviteLinkInput.value = '';

    const isCloudAuthed = this._repo.isAuthenticated();
    this._dom.shareLocalNotice.hidden = isCloudAuthed;
    this._dom.inviteForm.hidden = !isCloudAuthed;

    this._dom.shareModal.hidden = false;
    await this._renderMembersList();
  }

  async _renderMembersList() {
    this._dom.membersListEl.replaceChildren();
    try {
      const members = await this._repo.getMembers(this._activeListMeta.id);
      if (members.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'modal-empty';
        empty.textContent = 'Nenhum membro adicional nesta lista.';
        this._dom.membersListEl.appendChild(empty);
        return;
      }

      members.forEach((member) => {
        const row = document.createElement('div');
        row.className = 'member-row';

        const info = document.createElement('div');
        info.className = 'member-info';

        const nameEl = document.createElement('strong');
        nameEl.textContent = member.fullName || 'Usuário';

        const emailEl = document.createElement('span');
        emailEl.textContent = member.email || '';

        info.append(nameEl, emailEl);

        const controls = document.createElement('div');
        controls.className = 'member-controls';

        if (!this._repo.isAuthenticated() || !this._permissions.canModifyMember(member.role)) {
          const badge = document.createElement('span');
          badge.className = `role-badge role-${member.role}`;
          badge.textContent = ROLE_LABELS[member.role] || member.role;
          controls.appendChild(badge);
        } else {
          const roleSelect = document.createElement('select');
          roleSelect.className = 'member-role-select';
          roleSelect.setAttribute('aria-label', `Papel de ${member.fullName}`);

          INVITABLE_ROLES.forEach((role) => {
            const opt = document.createElement('option');
            opt.value = role;
            opt.textContent = ROLE_LABELS[role];
            if (role === member.role) opt.selected = true;
            roleSelect.appendChild(opt);
          });

          roleSelect.addEventListener('change', async () => {
            try {
              await this._repo.updateMemberRole(this._activeListMeta.id, member.userId, roleSelect.value);
              this.showToast(`Papel de ${member.fullName} alterado para ${ROLE_LABELS[roleSelect.value]}.`, 'success');
            } catch (error) {
              this.showToast(error.message || 'Erro ao alterar papel.', 'error');
              await this._renderMembersList();
            }
          });

          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'btn-icon btn-del';
          removeBtn.appendChild(createLinearSvgIcon(UI_ICONS.close, { size: 15, strokeWidth: 2 }));
          removeBtn.setAttribute('aria-label', `Remover ${member.fullName}`);
          removeBtn.setAttribute('title', `Remover ${member.fullName}`);
          removeBtn.addEventListener('click', () => {
            this._openConfirmModal({
              title: 'Remover membro',
              message: `Remover acesso de "${member.fullName}" a esta lista?`,
              confirmLabel: 'Remover acesso',
              onConfirm: async () => {
                try {
                  await this._repo.removeMember(this._activeListMeta.id, member.userId);
                  this.showToast(`Acesso de ${member.fullName} removido.`, 'info');
                  await this._renderMembersList();
                } catch (error) {
                  this.showToast(error.message || 'Erro ao remover membro.', 'error');
                }
              }
            });
          });

          controls.append(roleSelect, removeBtn);
        }

        row.append(info, controls);
        this._dom.membersListEl.appendChild(row);
      });
    } catch (error) {
      console.error('Erro ao carregar membros:', error);
      const errMsg = document.createElement('p');
      errMsg.className = 'modal-empty';
      errMsg.textContent = 'Não foi possível carregar os membros agora.';
      this._dom.membersListEl.appendChild(errMsg);
    }
  }

  async _handleCreateInvite(event) {
    event.preventDefault();
    if (!this._permissions.canManageMembers) return;

    const role = this._dom.inviteRoleSelect.value;
    try {
      const invite = await this._repo.createInvite(this._activeListMeta.id, role);
      this._dom.inviteLinkInput.value = invite.url;
      this._dom.inviteResultBox.hidden = false;
      this.showToast(`Link de convite (${ROLE_LABELS[role]}) gerado!`, 'success');
    } catch (error) {
      this.showToast(error.message || 'Erro ao gerar convite.', 'error');
    }
  }

  async _copyInviteLink() {
    const link = this._dom.inviteLinkInput.value;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      this.showToast('Link de convite copiado!', 'success');
    } catch (error) {
      console.error('Erro ao copiar link:', error);
      this._dom.inviteLinkInput.select();
      this.showToast('Selecione e copie o link manualmente.', 'warning');
    }
  }

  // =========================================================================
  // Tela Dedicada de Autenticação (Auth Gate — Supabase Auth)
  // =========================================================================

  _showAuthFeedback(message, tone = 'success') {
    const banner = this._dom.authFeedbackBanner;
    if (!banner) return;
    if (!message) {
      banner.textContent = '';
      banner.className = 'auth-feedback';
      banner.hidden = true;
      return;
    }
    const safeTone = ['success', 'warning', 'error'].includes(tone) ? tone : 'success';
    banner.textContent = message;
    banner.className = `auth-feedback is-${safeTone}`;
    banner.hidden = false;
  }

  _showAuthScreen(mode = 'signin') {
    this._showAuthFeedback('');
    this._setAuthMode(mode);
    const configured = this._repo.isCloudConfigured();

    this._dom.authConfigNotice.hidden = configured;
    this._dom.authOauthSection.hidden = !configured;
    this._dom.authForgotRow.hidden = !configured || this._authMode !== 'signin';
    this._dom.authInviteBanner.hidden = !this._pendingInviteToken;
    this._dom.authCancelBtn.hidden = configured;
    this._updateAuthPwaHint();
    this._resetAuthLoadingState();

    // Quando o Auth Gate está ativo, oculta completamente a aplicação principal
    if (this._dom.appShell) this._dom.appShell.hidden = true;
    if (this._dom.authScreen) this._dom.authScreen.hidden = false;

    if (configured) {
      (mode === 'signup' ? this._dom.authNameInput : this._dom.authEmailInput).focus();
    }
  }

  _isStandalonePwa() {
    const byMedia = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(display-mode: standalone)').matches;
    const byIosNavigator = typeof navigator !== 'undefined' && navigator.standalone === true;
    return Boolean(byMedia || byIosNavigator);
  }

  _isIosDevice() {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/i.test(ua)
      || (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1);
  }

  _updateAuthPwaHint() {
    const hintEl = this._dom.authPwaHint;
    if (!hintEl) return;

    const googleClientId = typeof this._repo.getGoogleClientId === 'function'
      ? this._repo.getGoogleClientId()
      : '';
    const showIosHint = this._repo.isCloudConfigured()
      && this._isStandalonePwa()
      && this._isIosDevice()
      && !googleClientId;

    if (showIosHint) {
      hintEl.textContent = 'No ícone da tela inicial (iOS), use E-mail e Senha acima ou abra no navegador Safari para entrar com Google.';
      hintEl.hidden = false;
    } else {
      hintEl.textContent = '';
      hintEl.hidden = true;
    }
  }

  async _createGisNoncePair() {
    if (typeof crypto === 'undefined' || !crypto.getRandomValues || !crypto.subtle) {
      return { rawNonce: '', hashedNonce: '' };
    }
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const rawNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawNonce));
    const hashedNonce = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    return { rawNonce, hashedNonce };
  }

  _loadGoogleIdentityScript() {
    if (typeof window !== 'undefined' && window.google?.accounts?.id) {
      return Promise.resolve(window.google.accounts.id);
    }
    if (typeof document === 'undefined') {
      return Promise.reject(new Error('Ambiente sem DOM para carregar Google Identity Services.'));
    }

    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
      if (existing && window.google?.accounts?.id) {
        resolve(window.google.accounts.id);
        return;
      }

      const script = existing || document.createElement('script');
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Tempo esgotado ao carregar autenticação Google.'));
        }
      }, 6000);

      const finishOk = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (window.google?.accounts?.id) {
          resolve(window.google.accounts.id);
        } else {
          reject(new Error('Serviço de identidade do Google indisponível.'));
        }
      };

      const finishErr = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('Não foi possível carregar o login do Google. Verifique sua conexão.'));
      };

      script.addEventListener('load', finishOk, { once: true });
      script.addEventListener('error', finishErr, { once: true });

      if (!existing) {
        script.src = GIS_SCRIPT_URL;
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
    });
  }

  async _signInWithGoogleGis(clientId) {
    const gisId = await this._loadGoogleIdentityScript();
    const { rawNonce, hashedNonce } = await this._createGisNoncePair();

    return new Promise((resolve, reject) => {
      let settled = false;
      const finalize = (fn, value) => {
        if (settled) return;
        settled = true;
        fn(value);
      };

      gisId.initialize({
        client_id: clientId,
        nonce: hashedNonce || undefined,
        ux_mode: 'popup',
        callback: async (response) => {
          try {
            if (!response || !response.credential) {
              finalize(reject, new Error('Credencial Google não recebida.'));
              return;
            }
            const user = await this._repo.signInWithGoogleIdToken(response.credential, rawNonce || undefined);
            finalize(resolve, user);
          } catch (error) {
            finalize(reject, error);
          }
        }
      });

      gisId.prompt((notification) => {
        if (!notification) return;
        const skipped = (typeof notification.isNotDisplayed === 'function' && notification.isNotDisplayed())
          || (typeof notification.isSkippedMoment === 'function' && notification.isSkippedMoment())
          || (typeof notification.isDismissedMoment === 'function' && notification.isDismissedMoment());
        if (skipped) {
          finalize(resolve, null);
        }
      });
    });
  }

  _openAuthModal(mode = 'signin') {
    this._showAuthScreen(mode);
  }

  async _handleGoogleAuth() {
    if (!this._repo.isCloudConfigured()) {
      this.showToast('Configure SUPABASE_URL e SUPABASE_ANON_KEY no .env para entrar com Google.', 'warning');
      return;
    }

    if (this._isGoogleRedirecting) return;

    const standalone = this._isStandalonePwa();
    const googleClientId = typeof this._repo.getGoogleClientId === 'function'
      ? this._repo.getGoogleClientId()
      : '';

    // Em PWA standalone no iOS sem GOOGLE_CLIENT_ID configurado, orienta sem travar a tela
    if (standalone && this._isIosDevice() && !googleClientId) {
      this._updateAuthPwaHint();
      this._showAuthFeedback(
        'No app instalado no iOS, entre com E-mail e Senha acima ou abra no navegador Safari para entrar com Google.',
        'warning'
      );
      this._resetAuthLoadingState();
      return;
    }

    try {
      this._isGoogleRedirecting = true;
      this._dom.authGoogleBtn.disabled = true;
      this._dom.authGoogleBtn.setAttribute('aria-busy', 'true');
      this._buildGoogleAuthButton('Redirecionando para o Google...');

      // Garante que digitação manual e botão principal permaneçam sempre liberados
      this._clearGoogleAuthResetTimer();
      this._googleAuthResetTimer = setTimeout(() => {
        if (this._isGoogleRedirecting) {
          this._resetAuthLoadingState();
        }
      }, GOOGLE_AUTH_RESET_TIMEOUT_MS);

      if (standalone && googleClientId) {
        const user = await this._signInWithGoogleGis(googleClientId);
        this._resetAuthLoadingState();

        if (!user) {
          return;
        }

        this.showToast(`Conectado como ${user.fullName}.`, 'success');
        this._showAppShell();
        if (this._pendingInviteToken) {
          await this._redeemPendingInvite();
        } else {
          await this._openDashboard();
        }
        return;
      }

      await this._repo.signInWithGoogle({ inviteToken: this._pendingInviteToken });
    } catch (error) {
      console.error('Erro ao iniciar login com Google:', error);
      this._resetAuthLoadingState();
      this._showAuthFeedback(error.message || 'Não foi possível iniciar o login com Google.', 'error');
      this.showToast(error.message || 'Não foi possível iniciar o login com Google.', 'error');
    }
  }

  _setAuthMode(mode) {
    this._authMode = mode === 'signup' ? 'signup' : 'signin';
    const isSignup = this._authMode === 'signup';

    if (this._dom.authScreenTitle) {
      this._dom.authScreenTitle.textContent = isSignup ? 'Criar conta' : 'Bem-vindo de volta';
    }
    if (this._dom.authScreenSubtitle) {
      this._dom.authScreenSubtitle.textContent = isSignup
        ? 'Preencha seus dados para sincronizar suas listas na nuvem'
        : 'Entre com suas credenciais para acessar suas listas';
    }

    this._dom.authNameGroup.hidden = !isSignup;
    this._dom.authNameInput.required = isSignup;
    this._dom.authForgotRow.hidden = isSignup || !this._repo.isCloudConfigured();
    this._dom.authPasswordInput.setAttribute('autocomplete', isSignup ? 'new-password' : 'current-password');
    this._dom.authPasswordInput.setAttribute(
      'placeholder',
      isSignup ? 'Mínimo 6 caracteres' : 'Digite sua senha'
    );
    this._dom.authSubmitBtn.textContent = isSignup ? 'Criar conta' : 'Entrar';

    if (this._dom.authSwitchText) {
      this._dom.authSwitchText.textContent = isSignup ? 'Já tem conta? ' : 'Não tem conta? ';
    }
    if (this._dom.authSwitchModeBtn) {
      this._dom.authSwitchModeBtn.textContent = isSignup ? 'Entrar' : 'Criar conta';
    }
  }

  async _handleForgotPassword() {
    if (!this._repo.isCloudConfigured()) {
      this.showToast('Configure SUPABASE_URL e SUPABASE_ANON_KEY no .env para redefinir sua senha.', 'warning');
      return;
    }

    const email = this._dom.authEmailInput.value.trim();
    if (!email || !email.includes('@')) {
      this._showAuthFeedback('Informe seu e-mail no campo acima e clique em "Redefinir senha".', 'warning');
      this._dom.authEmailInput.focus();
      return;
    }

    try {
      this._dom.authForgotBtn.disabled = true;
      const result = await this._repo.requestPasswordReset({ email });
      this._showAuthFeedback(result.message, 'success');
      this.showToast('E-mail de redefinição enviado!', 'success');
    } catch (error) {
      this._showAuthFeedback(error.message || 'Erro ao enviar e-mail de redefinição.', 'error');
      this.showToast(error.message || 'Erro ao enviar e-mail de redefinição.', 'error');
    } finally {
      this._dom.authForgotBtn.disabled = false;
    }
  }

  _openRecoveryModal() {
    this._dom.recoveryPasswordInput.value = '';
    this._dom.recoveryConfirmInput.value = '';
    this._dom.recoveryModal.hidden = false;
    this._dom.recoveryPasswordInput.focus();
  }

  async _handleRecoverySubmit(event) {
    event.preventDefault();
    const newPassword = this._dom.recoveryPasswordInput.value;
    const confirmPassword = this._dom.recoveryConfirmInput.value;

    if (!newPassword || newPassword.length < 6) {
      this.showToast('A nova senha deve ter pelo menos 6 caracteres.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      this.showToast('As senhas digitadas não conferem.', 'error');
      return;
    }

    try {
      this._dom.recoverySubmitBtn.disabled = true;
      const result = await this._repo.updatePassword(newPassword);
      this._closeModal(this._dom.recoveryModal);
      this.showToast(result.message, 'success');
    } catch (error) {
      this.showToast(error.message || 'Não foi possível redefinir a senha.', 'error');
    } finally {
      this._dom.recoverySubmitBtn.disabled = false;
    }
  }

  async _handleAuthSubmit(event) {
    event.preventDefault();

    const email = this._dom.authEmailInput.value;
    const password = this._dom.authPasswordInput.value;
    const fullName = this._dom.authNameInput.value;

    try {
      this._isAuthSubmitting = true;
      this._showAuthFeedback('');
      this._dom.authSubmitBtn.disabled = true;
      this._dom.authSubmitBtn.setAttribute('aria-busy', 'true');

      if (this._authMode === 'signup') {
        const res = await this._repo.signUp({
          fullName,
          email,
          password,
          inviteToken: this._pendingInviteToken
        });

        if (res.needsEmailConfirmation) {
          this._dom.authPasswordInput.value = '';
          this._setAuthMode('signin');
          this._showAuthFeedback(
            'Cadastro criado! Enviamos um link de confirmação para o seu e-mail. Confirme antes de entrar.',
            'success'
          );
          this.showToast('Cadastro criado! Confirme seu e-mail antes de entrar.', 'info');
          return;
        }
        this.showToast(`Bem-vindo(a), ${res.user.fullName}!`, 'success');
      } else {
        const user = await this._repo.signIn({ email, password });
        this.showToast(`Conectado como ${user.fullName}.`, 'success');
      }

      this._dom.authPasswordInput.value = '';
      this._authPasswordVisible = false;
      this._dom.authPasswordInput.type = 'password';
      this._renderPasswordToggleIcon();

      this._showAppShell();

      if (this._pendingInviteToken) {
        await this._redeemPendingInvite();
      } else {
        await this._openDashboard();
      }
    } catch (error) {
      this._showAuthFeedback(error.message || 'Falha na autenticação.', 'error');
      this.showToast(error.message || 'Falha na autenticação.', 'error');
    } finally {
      this._isAuthSubmitting = false;
      this._dom.authSubmitBtn.setAttribute('aria-busy', 'false');
      this._dom.authSubmitBtn.disabled = !this._repo.isCloudConfigured();
    }
  }

  // =========================================================================
  // Modal de Importação Automática de Lista por Texto
  // =========================================================================

  _openImportModal(mode = 'create-list') {
    this._importMode = mode === 'append-current' ? 'append-current' : 'create-list';
    this._importTypeManuallyChanged = false;
    this._lastImportParse = null;

    if (this._importMode === 'append-current' && !this._permissions.canEditItems) {
      this.showToast('Modo somente leitura: você não tem permissão para importar itens nesta lista.', 'warning');
      return;
    }

    const isCreateMode = this._importMode === 'create-list';
    this._dom.importNewListFields.hidden = !isCreateMode;
    this._dom.importModalTitle.textContent = isCreateMode
      ? 'Importar lista por texto'
      : 'Importar itens para a lista atual';
    this._dom.importModalSubtitle.textContent = isCreateMode
      ? 'Cole uma lista do WhatsApp ou itens escritos à mão para criar uma nova lista organizada por categoria.'
      : `Cole texto do WhatsApp ou itens escritos à mão para adicionar em "${this._activeListMeta?.name || 'Lista atual'}".`;

    this._dom.importListNameInput.value = '';
    this._dom.importListTypeSelect.value = isCreateMode
      ? DEFAULT_LIST_TYPE
      : (this._list.listType || DEFAULT_LIST_TYPE);
    this._dom.importTextInput.value = '';
    this._dom.importPreviewBox.hidden = true;
    this._dom.importPreviewGroups.replaceChildren();
    this._dom.importSubmitBtn.disabled = true;
    this._dom.importSubmitBtn.textContent = isCreateMode
      ? 'Criar lista com itens'
      : 'Adicionar à lista atual';

    this._dom.importTextModal.hidden = false;
    this._dom.importTextInput.focus();
  }

  _updateImportPreview() {
    const rawText = this._dom.importTextInput.value;
    const isCreateMode = this._importMode === 'create-list';

    const parseOptions = isCreateMode
      ? (this._importTypeManuallyChanged ? { listType: this._dom.importListTypeSelect.value } : {})
      : { listType: this._list.listType || DEFAULT_LIST_TYPE };

    const parsed = ListTextParserService.parse(rawText, parseOptions);
    this._lastImportParse = parsed;

    if (isCreateMode && !this._importTypeManuallyChanged && parsed.items.length > 0) {
      this._dom.importListTypeSelect.value = parsed.suggestedListType;
    }

    const totalItems = parsed.items.length;
    if (totalItems === 0) {
      this._dom.importPreviewBox.hidden = true;
      this._dom.importPreviewGroups.replaceChildren();
      this._dom.importSubmitBtn.disabled = true;
      this._dom.importSubmitBtn.textContent = isCreateMode
        ? 'Criar lista com itens'
        : 'Adicionar à lista atual';
      return;
    }

    // Agrupa itens por categoria preservando ordem de aparição
    const grouped = new Map();
    parsed.items.forEach((item) => {
      if (!grouped.has(item.category)) {
        grouped.set(item.category, []);
      }
      grouped.get(item.category).push(item);
    });

    const catCount = grouped.size;
    const activeType = isCreateMode
      ? this._dom.importListTypeSelect.value
      : (this._list.listType || DEFAULT_LIST_TYPE);
    const strategy = getListStrategy(activeType);

    this._dom.importPreviewSummary.textContent = `${totalItems} ${totalItems === 1 ? 'item identificado' : 'itens identificados'} em ${catCount} ${catCount === 1 ? 'categoria' : 'categorias'} (${strategy.label})`;

    if (parsed.ignoredLines.length > 0) {
      this._dom.importPreviewIgnored.textContent = `${parsed.ignoredLines.length} ${parsed.ignoredLines.length === 1 ? 'linha ignorada' : 'linhas ignoradas'}`;
      this._dom.importPreviewIgnored.hidden = false;
    } else {
      this._dom.importPreviewIgnored.hidden = true;
    }

    const groupsEl = this._dom.importPreviewGroups;
    groupsEl.replaceChildren();

    grouped.forEach((items, category) => {
      const groupWrap = document.createElement('div');
      groupWrap.className = 'import-preview-group';

      const groupTitle = document.createElement('span');
      groupTitle.className = 'import-preview-group-title';
      groupTitle.textContent = `${category} (${items.length})`;
      groupWrap.appendChild(groupTitle);

      items.forEach((item) => {
        const row = document.createElement('div');
        row.className = item.done ? 'import-preview-row is-done' : 'import-preview-row';

        const desc = document.createElement('span');
        desc.className = 'import-preview-desc';
        desc.textContent = item.desc;

        const meta = document.createElement('span');
        meta.className = 'import-preview-meta price-value';
        const qtyPart = `${formatQuantity(item.qtd)} ${item.unit}`;
        const pricePart = strategy.showPrices && item.price > 0
          ? ` × ${formatCurrency(item.price)}`
          : '';
        const statusPart = item.done ? ' • concluído' : '';
        meta.textContent = `${qtyPart}${pricePart}${statusPart}`;

        row.append(desc, meta);
        groupWrap.appendChild(row);
      });

      groupsEl.appendChild(groupWrap);
    });

    this._dom.importPreviewBox.hidden = false;
    this._dom.importSubmitBtn.disabled = false;
    this._dom.importSubmitBtn.textContent = isCreateMode
      ? `Criar lista com ${totalItems} ${totalItems === 1 ? 'item' : 'itens'}`
      : `Adicionar ${totalItems} ${totalItems === 1 ? 'item' : 'itens'} à lista`;
  }

  async _handleImportSubmit(event) {
    event.preventDefault();
    const isCreateMode = this._importMode === 'create-list';
    const targetType = isCreateMode
      ? this._dom.importListTypeSelect.value
      : (this._list.listType || DEFAULT_LIST_TYPE);

    const parsed = ListTextParserService.parse(this._dom.importTextInput.value, { listType: targetType });
    if (parsed.items.length === 0) {
      this.showToast('Cole ao menos um item válido para importar.', 'warning');
      return;
    }

    try {
      this._dom.importSubmitBtn.disabled = true;
      this._dom.importSubmitBtn.textContent = 'Importando...';

      if (isCreateMode) {
        const chosenName = this._dom.importListNameInput.value.trim() || parsed.suggestedName;
        const createdList = await this._repo.createList({
          name: chosenName,
          listType: targetType
        });

        try {
          await this._repo.addListItemsBatch(createdList.id, parsed.items);
        } catch (batchErr) {
          // Limpeza best-effort caso a inserção em lote falhe
          try {
            await this._repo.deleteList(createdList.id);
          } catch {
            // Ignora erro na limpeza
          }
          throw batchErr;
        }

        this._closeModal(this._dom.importTextModal);
        await this._reloadListsAndActive(createdList.id);
        this.showToast(
          `Lista "${createdList.name}" criada com ${parsed.items.length} ${parsed.items.length === 1 ? 'item' : 'itens'}!`,
          'success'
        );
      } else {
        if (!this._permissions.canEditItems || !this._activeListMeta) {
          throw new Error('Sem permissão para adicionar itens nesta lista.');
        }

        const inserted = await this._repo.addListItemsBatch(this._activeListMeta.id, parsed.items);
        inserted.forEach((item) => this._list.addItem(item));

        this._closeModal(this._dom.importTextModal);
        this.render();
        this.showToast(
          `${inserted.length} ${inserted.length === 1 ? 'item importado' : 'itens importados'} para "${this._activeListMeta.name}"!`,
          'success'
        );
      }
    } catch (error) {
      console.error('Erro ao importar lista por texto:', error);
      this.showToast(error.message || 'Não foi possível importar os itens.', 'error');
      this._updateImportPreview();
    }
  }

  // =========================================================================
  // Confirmação, Exportação e Toasts
  // =========================================================================

  _openConfirmModal({ title, message, confirmLabel = 'Confirmar', onConfirm }) {
    this._confirmAction = onConfirm;
    this._dom.confirmTitle.textContent = title;
    this._dom.confirmMessage.textContent = message;
    this._dom.confirmAcceptBtn.textContent = confirmLabel;
    this._dom.confirmModal.hidden = false;
    this._dom.confirmAcceptBtn.focus();
  }

  _closeConfirmModal() {
    this._confirmAction = null;
    this._dom.confirmModal.hidden = true;
  }

  async _executeConfirmAction() {
    const action = this._confirmAction;
    this._closeConfirmModal();
    if (typeof action === 'function') {
      await action();
    }
  }

  async _handleShare() {
    try {
      const result = await this._whatsapp.export(this._list);
      this.showToast(result.message, 'success');
    } catch (error) {
      this.showToast(error.message || 'Erro ao compartilhar lista.', 'error');
    }
  }

  async _handlePdf() {
    try {
      const result = await this._pdf.export(this._list);
      this.showToast(result.message, 'success');
    } catch (error) {
      this.showToast(error.message || 'Erro ao gerar PDF.', 'error');
    }
  }

  showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.textContent = message;

    this._dom.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-leaving');
      setTimeout(() => toast.remove(), 220);
    }, 3400);
  }

  // =========================================================================
  // Renderização (100% DOM API + RBAC)
  // =========================================================================

  render() {
    this._renderHeaderAndPermissions();
    this._renderSummary();
    this._renderFilters();
    this._renderList();
    this._syncDrawerState();
  }

  _renderHeaderAndPermissions() {
    const strategy = this._list.strategy;
    const listName = this._activeListMeta ? this._activeListMeta.name : 'Mercado Checklist';
    this._dom.activeListTitle.textContent = listName;

    this._dom.activeRoleBadge.textContent = this._permissions.label;
    this._dom.activeRoleBadge.className = `role-badge role-${this._permissions.role}`;

    const isReadOnly = this._permissions.isReadOnly;
    this._dom.readonlyBanner.hidden = !isReadOnly;
    this._dom.addSection.hidden = isReadOnly;

    this._dom.budgetSection.hidden = !strategy.showBudget;
    this._dom.budgetBtn.hidden = !this._permissions.canEditSettings || !strategy.showBudget;
    this._dom.clearDoneBtn.hidden = !this._permissions.canEditItems;
    this._dom.clearAllBtn.hidden = !this._permissions.canEditSettings;
  }

  _renderSummary() {
    const summary = this._list.getSummary();
    const [card1, card2, card3] = summary.cards;
    const strategy = this._list.strategy;

    this._dom.headerSubtitle.textContent = summary.totalCount === 0
      ? `Lista de ${strategy.label} • pronta para preencher`
      : `${summary.doneCount} de ${summary.totalCount} ${summary.totalCount === 1 ? 'item' : 'itens'} (${strategy.doneFilterLabel.toLowerCase()})`;

    this._dom.summaryLabel1.textContent = card1.label;
    this._dom.summaryLabel2.textContent = card2.label;
    this._dom.summaryLabel3.textContent = card3.label;

    this._dom.totalInCart.textContent = card1.value;
    this._dom.totalRemaining.textContent = card2.value;
    this._dom.totalGrand.textContent = card3.value;

    this._dom.countInCart.textContent = card1.countLabel;
    this._dom.countRemaining.textContent = card2.countLabel;
    this._dom.countTotal.textContent = card3.countLabel;

    if (summary.showBudget) {
      if (!summary.budget) {
        this._dom.budgetText.textContent = 'Nenhum orçamento definido';
        this._dom.budgetBtn.textContent = 'Definir orçamento';
        this._dom.budgetBarWrap.hidden = true;
      } else {
        const clampedPercent = Math.min(summary.budgetUsagePercent, 100);
        const roundedPercent = Math.round(summary.budgetUsagePercent);
        const balance = summary.budgetBalance;

        const statusLabel = balance >= 0
          ? `Restam ${formatCurrency(balance)}`
          : `Excedeu ${formatCurrency(Math.abs(balance))}`;

        this._dom.budgetText.textContent = `Orçamento: ${formatCurrency(summary.budget)} • ${statusLabel} (${roundedPercent}%)`;
        this._dom.budgetBtn.textContent = 'Alterar';
        this._dom.budgetBarWrap.hidden = false;

        this._dom.budgetBarFill.style.width = `${clampedPercent}%`;
        this._dom.budgetBarFill.className = 'budget-bar-fill';

        if (summary.budgetUsagePercent > 100) {
          this._dom.budgetBarFill.classList.add('budget-over');
        } else if (summary.budgetUsagePercent >= 80) {
          this._dom.budgetBarFill.classList.add('budget-warn');
        }
      }
    }

    this._dom.clearDoneBtn.disabled = summary.doneCount === 0;
    this._dom.clearAllBtn.disabled = summary.totalCount === 0;
  }

  _renderFilters() {
    const totals = this._list.getTotals();
    this._dom.filterCountAll.textContent = String(totals.totalCount);
    this._dom.filterCountPending.textContent = String(totals.pendingCount);
    this._dom.filterCountDone.textContent = String(totals.doneCount);

    this._dom.filterButtons.forEach((btn) => {
      const isActive = btn.dataset.filter === this._list.filter;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  _renderList() {
    this._dom.listEl.replaceChildren();
    const visibleItems = this._list.getFilteredItems();

    if (visibleItems.length === 0) {
      this._dom.listEl.appendChild(this._createEmptyState());
      return;
    }

    const fragment = document.createDocumentFragment();
    visibleItems.forEach((item) => {
      fragment.appendChild(this._createItemCard(item));
    });
    this._dom.listEl.appendChild(fragment);
  }

  _createEmptyState() {
    const li = document.createElement('li');
    li.className = 'empty-state';

    const icon = document.createElement('div');
    icon.className = 'empty-icon';
    icon.setAttribute('aria-hidden', 'true');

    const title = document.createElement('p');
    title.className = 'empty-title';

    const hint = document.createElement('p');
    hint.className = 'empty-hint';

    if (this._list.isEmpty) {
      icon.appendChild(createLinearSvgIcon(UI_ICONS.listEmpty, { size: 22, strokeWidth: 1.7 }));
      title.textContent = 'Esta lista está vazia';
      hint.textContent = this._permissions.isReadOnly
        ? 'Aguarde um editor ou administrador adicionar itens nesta lista.'
        : 'Adicione o primeiro item acima — você pode deixar o preço em branco para preencher no mercado.';
      li.append(icon, title, hint);
      return li;
    }

    icon.appendChild(createLinearSvgIcon(UI_ICONS.search, { size: 22, strokeWidth: 1.7 }));
    title.textContent = 'Nenhum item encontrado';
    hint.textContent = 'Tente ajustar o termo de busca, o filtro de status ou a categoria selecionada.';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn-secondary btn-sm';
    resetBtn.textContent = 'Limpar filtros';
    resetBtn.addEventListener('click', () => {
      this._list.setFilter('all');
      this._list.setCategoryFilter('all');
      this._list.setSearchQuery('');
      this._dom.searchInput.value = '';
      this._dom.clearSearchBtn.hidden = true;
      this._dom.categoryFilterSelect.value = 'all';
      this.render();
    });

    li.append(icon, title, hint, resetBtn);
    return li;
  }

  _createItemCard(item) {
    const li = document.createElement('li');
    li.className = item.done ? 'item-card is-done' : 'item-card';

    const canEdit = this._permissions.canEditItems;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'item-checkbox';
    checkbox.checked = item.done;
    checkbox.disabled = !canEdit;
    checkbox.setAttribute('aria-label', `Marcar ${item.desc} como no carrinho`);
    checkbox.addEventListener('change', () => this._handleToggleItem(item));

    const info = document.createElement('div');
    info.className = 'item-info';

    const topRow = document.createElement('div');
    topRow.className = 'item-top-row';

    const title = document.createElement('strong');
    title.className = 'item-title';
    title.textContent = item.desc;

    const badge = document.createElement('span');
    const slug = CATEGORY_SLUGS[item.category] || 'outros';
    badge.className = `category-badge cat-${slug}`;
    badge.textContent = item.category;

    topRow.append(title, badge);

    const meta = document.createElement('div');
    meta.className = 'item-meta';

    const showPrices = this._list.strategy.showPrices;
    const qtyAndPrice = document.createElement('span');
    qtyAndPrice.className = 'price-value';

    if (showPrices) {
      qtyAndPrice.textContent = `${formatQuantity(item.qtd)} ${item.unit} × ${formatCurrency(item.price)}`;
      const subtotal = document.createElement('strong');
      subtotal.className = 'item-subtotal price-value';
      subtotal.textContent = formatCurrency(item.subtotal);
      meta.append(qtyAndPrice, subtotal);

      if (item.price === 0) {
        const noPriceBadge = document.createElement('span');
        noPriceBadge.className = 'no-price-badge';
        noPriceBadge.textContent = 'Sem preço';
        meta.appendChild(noPriceBadge);
      }

      const history = item.priceHistory;
      if (history.length > 0 && item.price > 0) {
        const refEntry = history.length >= 2 ? history[history.length - 2] : history[0];
        if (refEntry && refEntry.price > 0) {
          const histBadge = document.createElement('span');
          const diff = item.price - refEntry.price;
          if (Math.abs(diff) >= 0.01) {
            const pct = Math.round((diff / refEntry.price) * 100);
            histBadge.className = `price-history-badge price-value ${diff > 0 ? 'price-up' : 'price-down'}`;
            histBadge.textContent = `${diff > 0 ? '+' : ''}${pct}% vs ${formatCurrency(refEntry.price)}`;
          } else {
            histBadge.className = 'price-history-badge price-value';
            histBadge.textContent = `Último: ${formatCurrency(refEntry.price)}`;
          }
          meta.appendChild(histBadge);
        }
      }
    } else {
      qtyAndPrice.textContent = `${formatQuantity(item.qtd)} ${item.unit}`;
      meta.appendChild(qtyAndPrice);
    }

    info.append(topRow, meta);
    li.append(checkbox, info);

    if (canEdit) {
      const actions = document.createElement('div');
      actions.className = 'item-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn-icon btn-edit';
      editBtn.appendChild(createLinearSvgIcon(UI_ICONS.edit, { size: 15, strokeWidth: 1.8 }));
      editBtn.setAttribute('aria-label', `Editar ${item.desc}`);
      editBtn.setAttribute('title', 'Editar item');
      editBtn.addEventListener('click', () => this._openEditModal(item));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-icon btn-del';
      delBtn.appendChild(createLinearSvgIcon(UI_ICONS.trash, { size: 15, strokeWidth: 1.8 }));
      delBtn.setAttribute('aria-label', `Remover ${item.desc}`);
      delBtn.setAttribute('title', 'Remover item');
      delBtn.addEventListener('click', () => this._requestRemoveItem(item));

      actions.append(editBtn, delBtn);
      li.appendChild(actions);
    }

    return li;
  }
}
