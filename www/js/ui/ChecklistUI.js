import { ALLOWED_UNITS, CATEGORIES, DEFAULT_CATEGORY, DEFAULT_UNIT } from '../models/ShoppingItem.js';
import { ShoppingList } from '../models/ShoppingList.js';
import {
  INVITABLE_ROLES,
  ListPermissions,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS
} from '../models/ListPermissions.js';
import { formatCurrency, formatQuantity } from '../utils/formatters.js';
import { DrawerMenu } from './DrawerMenu.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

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
    this._pendingInviteToken = null;
    this._theme = 'light';
    this._drawer = null;
    this._dom = {};
  }

  /**
   * Inicializa a UI, carrega listas/permissões e processa convites na URL.
   * @param {{ inviteToken?: string | null }} [bootOptions]
   */
  async init(bootOptions = {}) {
    this._cacheElements();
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
      onExportWhatsApp: () => this._handleShare(),
      onExportPdf: () => this._handlePdf()
    });

    this._bindEvents();

    const oauthResult = bootOptions.oauthResult || null;
    if (oauthResult && oauthResult.handled) {
      if (oauthResult.error) {
        this.showToast(oauthResult.error, 'error');
      } else if (oauthResult.isPasswordRecovery) {
        this._openRecoveryModal();
      } else if (oauthResult.user) {
        this.showToast(`Conectado como ${oauthResult.user.fullName}.`, 'success');
      }
    }

    const inviteToken = bootOptions.inviteToken || null;
    if (inviteToken) {
      await this._handleIncomingInvite(inviteToken);
    }

    await this._reloadListsAndActive(settings.activeListId);
  }

  _cacheElements() {
    this._dom = {
      // Header e Drawer
      drawerMount: document.getElementById('drawer-mount'),
      drawerOpenBtn: document.getElementById('btn-drawer-open'),
      activeListTitle: document.getElementById('active-list-title'),
      activeRoleBadge: document.getElementById('active-role-badge'),
      headerSubtitle: document.getElementById('header-subtitle'),
      themeToggleBtn: document.getElementById('btn-theme-toggle'),
      themeIcon: document.getElementById('theme-icon'),
      readonlyBanner: document.getElementById('readonly-banner'),

      // Resumo financeiro e orçamento
      totalInCart: document.getElementById('total-in-cart'),
      totalRemaining: document.getElementById('total-remaining'),
      totalGrand: document.getElementById('total-grand'),
      countInCart: document.getElementById('count-in-cart'),
      countRemaining: document.getElementById('count-remaining'),
      countTotal: document.getElementById('count-total'),
      budgetText: document.getElementById('budget-text'),
      budgetBtn: document.getElementById('btn-budget'),
      budgetBarWrap: document.getElementById('budget-bar-wrap'),
      budgetBarFill: document.getElementById('budget-bar-fill'),

      // Formulário de adição
      addSection: document.getElementById('add-item-section'),
      addForm: document.getElementById('item-form'),
      descInput: document.getElementById('desc'),
      categorySelect: document.getElementById('category'),
      qtdInput: document.getElementById('qtd'),
      unitSelect: document.getElementById('unit'),
      priceInput: document.getElementById('price'),

      // Busca, filtros e ações em lote
      searchInput: document.getElementById('search-input'),
      clearSearchBtn: document.getElementById('btn-clear-search'),
      filterButtons: Array.from(document.querySelectorAll('[data-filter]')),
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
      editDesc: document.getElementById('edit-desc'),
      editCategory: document.getElementById('edit-category'),
      editQtd: document.getElementById('edit-qtd'),
      editUnit: document.getElementById('edit-unit'),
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

      // Modal de Autenticação (Entrar / Criar Conta)
      authModal: document.getElementById('auth-modal'),
      authInviteBanner: document.getElementById('auth-invite-banner'),
      authFeedbackBanner: document.getElementById('auth-feedback-banner'),
      authConfigNotice: document.getElementById('auth-config-notice'),
      authOauthSection: document.getElementById('auth-oauth-section'),
      authGoogleBtn: document.getElementById('btn-auth-google'),
      authTabSignin: document.getElementById('tab-auth-signin'),
      authTabSignup: document.getElementById('tab-auth-signup'),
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

      // Toasts
      toastContainer: document.getElementById('toast-container')
    };
  }

  _populateSelects() {
    this._fillSelect(this._dom.unitSelect, ALLOWED_UNITS, DEFAULT_UNIT);
    this._fillSelect(this._dom.editUnit, ALLOWED_UNITS, DEFAULT_UNIT);
    this._fillSelect(this._dom.categorySelect, CATEGORIES, DEFAULT_CATEGORY);
    this._fillSelect(this._dom.editCategory, CATEGORIES, DEFAULT_CATEGORY);

    const catFilter = this._dom.categoryFilterSelect;
    catFilter.replaceChildren();
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'Todas as categorias';
    catFilter.appendChild(allOpt);
    CATEGORIES.forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      catFilter.appendChild(opt);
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
    this._dom.themeIcon.textContent = isDark ? '☀️' : '🌙';
    this._dom.themeToggleBtn.setAttribute(
      'aria-label',
      isDark ? 'Alternar para tema claro' : 'Alternar para tema escuro'
    );

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0f172a' : '#0f62fe');
    }

    if (persist) {
      this._repo.saveSettings({
        theme: this._theme,
        budget: this._list.budget,
        activeListId: this._activeListMeta ? this._activeListMeta.id : null
      });
    }

    this._syncDrawerState();
  }

  _bindEvents() {
    this._dom.themeToggleBtn.addEventListener('click', () => {
      this._applyTheme(this._theme === 'dark' ? 'light' : 'dark', true);
    });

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

    // Modal de autenticação
    this._dom.authGoogleBtn.addEventListener('click', () => this._handleGoogleAuth());
    this._dom.authForgotBtn.addEventListener('click', () => this._handleForgotPassword());
    this._dom.authTabSignin.addEventListener('click', () => this._setAuthMode('signin'));
    this._dom.authTabSignup.addEventListener('click', () => this._setAuthMode('signup'));
    this._dom.authForm.addEventListener('submit', (event) => this._handleAuthSubmit(event));
    this._dom.authCancelBtn.addEventListener('click', () => this._closeModal(this._dom.authModal));
    this._dom.authModal.addEventListener('click', (event) => {
      if (event.target === this._dom.authModal) this._closeModal(this._dom.authModal);
    });

    // Modal de redefinição de senha
    this._dom.recoveryForm.addEventListener('submit', (event) => this._handleRecoverySubmit(event));
    this._dom.recoveryCancelBtn.addEventListener('click', () => this._closeModal(this._dom.recoveryModal));
    this._dom.recoveryModal.addEventListener('click', (event) => {
      if (event.target === this._dom.recoveryModal) this._closeModal(this._dom.recoveryModal);
    });

    // Escape fecha modais abertos
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      [
        this._dom.editModal,
        this._dom.budgetModal,
        this._dom.confirmModal,
        this._dom.listsModal,
        this._dom.shareModal,
        this._dom.authModal,
        this._dom.recoveryModal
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
  // Carga de Listas, Convites e Assinatura Realtime
  // =========================================================================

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

    this._unsubscribeRealtime();
    this._activeListMeta = meta;
    this._permissions = ListPermissions.fromRole(meta.role);

    this._repo.saveSettings({
      theme: this._theme,
      budget: meta.budget,
      activeListId: meta.id
    });

    const { items, migrated, recoveredFromError } = await this._repo.loadListItems(meta.id);
    this._list = new ShoppingList(items, meta.budget);

    this._unsubscribeRealtime = this._repo.subscribeToList(meta.id, async () => {
      try {
        const refreshed = await this._repo.loadListItems(meta.id);
        this._list = new ShoppingList(refreshed.items, this._activeListMeta.budget);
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

  _handleDrawerNavigate(action) {
    if (action === 'checklist') {
      this._syncDrawerState('checklist');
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
    }
  }

  async _handleDrawerAuthAction() {
    if (this._repo.isAuthenticated()) {
      this._openConfirmModal({
        title: 'Sair da conta',
        message: 'Deseja desconectar sua conta e retornar ao Modo Local?',
        confirmLabel: 'Sair',
        onConfirm: async () => {
          await this._repo.signOut();
          this.showToast('Sessão encerrada. Você está no Modo Local.', 'info');
          await this._reloadListsAndActive();
        }
      });
      return;
    }

    this._openAuthModal('signin');
  }

  _syncDrawerState(activeSection = 'checklist') {
    if (!this._drawer) return;
    const ownListsCount = this._lists.filter((l) => !l.isShared).length;
    const sharedListsCount = this._lists.filter((l) => l.isShared).length;

    this._drawer.update({
      user: this._repo.getCurrentUser(),
      permissions: this._permissions,
      theme: this._theme,
      ownListsCount,
      sharedListsCount,
      activeSection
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
      const created = this._list.addItem({
        desc: this._dom.descInput.value,
        qtd: this._dom.qtdInput.value,
        unit: this._dom.unitSelect.value,
        price: this._dom.priceInput.value,
        category: this._dom.categorySelect.value
      });

      const persisted = await this._repo.addListItem(this._activeListMeta.id, created);
      if (persisted && persisted.id !== created.id) {
        this._list.removeItem(created.id);
        this._list.addItem(persisted);
      }

      this._dom.descInput.value = '';
      this._dom.qtdInput.value = '1';
      this._dom.priceInput.value = '';
      this._dom.descInput.focus();

      this.render();
      this.showToast(`"${created.desc}" adicionado à lista.`, 'success');
    } catch (error) {
      this.showToast(error.message || 'Verifique os campos do item.', 'error');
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

    try {
      const updated = this._list.updateItem(this._editingItemId, {
        desc: this._dom.editDesc.value,
        category: this._dom.editCategory.value,
        qtd: this._dom.editQtd.value,
        unit: this._dom.editUnit.value,
        price: this._dom.editPrice.value
      });

      await this._repo.updateListItem(this._activeListMeta.id, updated);
      this._closeModal(this._dom.editModal);
      this.render();
      this.showToast(`"${updated.desc}" atualizado.`, 'success');
    } catch (error) {
      this.showToast(error.message || 'Erro ao atualizar item.', 'error');
    }
  }

  async _handleToggleItem(item) {
    if (!this._permissions.canEditItems) return;

    try {
      const toggled = this._list.toggleItem(item.id);
      if (!toggled) return;
      await this._repo.updateListItem(this._activeListMeta.id, toggled);
      this.render();
    } catch (error) {
      this.showToast(error.message || 'Erro ao atualizar status do item.', 'error');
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
      this.showToast(error.message || 'Valor de orçamento inválido.', 'error');
    }
  }

  async _handleBudgetClear() {
    if (!this._permissions.canEditSettings) return;
    try {
      this._list.setBudget(null);
      await this._repo.updateList(this._activeListMeta.id, { budget: null });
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

      const nameEl = document.createElement('strong');
      nameEl.textContent = listMeta.name;

      const roleBadge = document.createElement('span');
      const perms = ListPermissions.fromRole(listMeta.role);
      roleBadge.className = `role-badge role-${perms.role}`;
      roleBadge.textContent = perms.label;

      selectBtn.append(nameEl, roleBadge);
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
        delBtn.textContent = '✕';
        delBtn.setAttribute('aria-label', `Excluir lista ${listMeta.name}`);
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
    if (!name) {
      this.showToast('Informe o nome da nova lista.', 'error');
      return;
    }

    try {
      const created = await this._repo.createList({ name });
      this._dom.newListNameInput.value = '';
      this._closeModal(this._dom.listsModal);
      await this._reloadListsAndActive(created.id);
      this.showToast(`Lista "${created.name}" criada!`, 'success');
    } catch (error) {
      this.showToast(error.message || 'Erro ao criar nova lista.', 'error');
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
          removeBtn.textContent = '✕';
          removeBtn.setAttribute('aria-label', `Remover ${member.fullName}`);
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
  // Modal de Autenticação (Supabase Auth)
  // =========================================================================

  _showAuthFeedback(message) {
    if (!this._dom.authFeedbackBanner) return;
    if (!message) {
      this._dom.authFeedbackBanner.textContent = '';
      this._dom.authFeedbackBanner.hidden = true;
      return;
    }
    this._dom.authFeedbackBanner.textContent = message;
    this._dom.authFeedbackBanner.hidden = false;
  }

  _openAuthModal(mode = 'signin') {
    this._showAuthFeedback('');
    this._setAuthMode(mode);
    const configured = this._repo.isCloudConfigured();

    this._dom.authConfigNotice.hidden = configured;
    this._dom.authOauthSection.hidden = !configured;
    this._dom.authGoogleBtn.disabled = !configured;
    this._dom.authForgotBtn.hidden = !configured || this._authMode !== 'signin';
    this._buildGoogleAuthButton('Continuar com Google');
    this._dom.authInviteBanner.hidden = !this._pendingInviteToken;
    this._dom.authSubmitBtn.disabled = !configured;
    this._dom.authModal.hidden = false;

    if (configured) {
      (mode === 'signup' ? this._dom.authNameInput : this._dom.authEmailInput).focus();
    }
  }

  async _handleGoogleAuth() {
    if (!this._repo.isCloudConfigured()) {
      this.showToast('Configure SUPABASE_URL e SUPABASE_ANON_KEY no .env para entrar com Google.', 'warning');
      return;
    }

    try {
      this._dom.authGoogleBtn.disabled = true;
      this._buildGoogleAuthButton('Redirecionando para o Google...');
      await this._repo.signInWithGoogle({ inviteToken: this._pendingInviteToken });
    } catch (error) {
      console.error('Erro ao iniciar login com Google:', error);
      this._dom.authGoogleBtn.disabled = false;
      this._buildGoogleAuthButton('Continuar com Google');
      this.showToast(error.message || 'Não foi possível iniciar o login com Google.', 'error');
    }
  }

  _setAuthMode(mode) {
    this._authMode = mode === 'signup' ? 'signup' : 'signin';
    const isSignup = this._authMode === 'signup';

    this._dom.authTabSignin.classList.toggle('active', !isSignup);
    this._dom.authTabSignup.classList.toggle('active', isSignup);
    this._dom.authNameGroup.hidden = !isSignup;
    this._dom.authForgotBtn.hidden = isSignup || !this._repo.isCloudConfigured();
    this._dom.authPasswordInput.setAttribute('autocomplete', isSignup ? 'new-password' : 'current-password');
    this._dom.authSubmitBtn.textContent = isSignup ? 'Criar conta' : 'Entrar';
  }

  async _handleForgotPassword() {
    if (!this._repo.isCloudConfigured()) {
      this.showToast('Configure SUPABASE_URL e SUPABASE_ANON_KEY no .env para redefinir sua senha.', 'warning');
      return;
    }

    const email = this._dom.authEmailInput.value.trim();
    if (!email || !email.includes('@')) {
      this.showToast('Digite seu e-mail acima e clique em "Esqueci minha senha".', 'warning');
      this._dom.authEmailInput.focus();
      return;
    }

    try {
      this._dom.authForgotBtn.disabled = true;
      const result = await this._repo.requestPasswordReset({ email });
      this._showAuthFeedback(result.message);
      this.showToast('E-mail de redefinição enviado!', 'success');
    } catch (error) {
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
      this._showAuthFeedback('');
      this._dom.authSubmitBtn.disabled = true;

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
            'Cadastro criado! Enviamos um link de confirmação para o seu e-mail. Confirme antes de entrar.'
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
      this._closeModal(this._dom.authModal);

      if (this._pendingInviteToken) {
        await this._redeemPendingInvite();
      } else {
        await this._reloadListsAndActive();
      }
    } catch (error) {
      this.showToast(error.message || 'Falha na autenticação.', 'error');
    } finally {
      this._dom.authSubmitBtn.disabled = !this._repo.isCloudConfigured();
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
    const listName = this._activeListMeta ? this._activeListMeta.name : 'Mercado Checklist';
    this._dom.activeListTitle.textContent = listName;

    this._dom.activeRoleBadge.textContent = this._permissions.label;
    this._dom.activeRoleBadge.className = `role-badge role-${this._permissions.role}`;

    const isReadOnly = this._permissions.isReadOnly;
    this._dom.readonlyBanner.hidden = !isReadOnly;
    this._dom.addSection.hidden = isReadOnly;

    this._dom.budgetBtn.hidden = !this._permissions.canEditSettings;
    this._dom.clearDoneBtn.hidden = !this._permissions.canEditItems;
    this._dom.clearAllBtn.hidden = !this._permissions.canEditSettings;
  }

  _renderSummary() {
    const totals = this._list.getTotals();

    this._dom.headerSubtitle.textContent = totals.totalCount === 0
      ? 'Organize suas compras em tempo real'
      : `${totals.doneCount} de ${totals.totalCount} ${totals.totalCount === 1 ? 'item' : 'itens'} no carrinho`;

    this._dom.totalInCart.textContent = formatCurrency(totals.inCartTotal);
    this._dom.totalRemaining.textContent = formatCurrency(totals.remainingTotal);
    this._dom.totalGrand.textContent = formatCurrency(totals.grandTotal);

    this._dom.countInCart.textContent = `${totals.doneCount} ${totals.doneCount === 1 ? 'item' : 'itens'}`;
    this._dom.countRemaining.textContent = `${totals.pendingCount} ${totals.pendingCount === 1 ? 'item' : 'itens'}`;
    this._dom.countTotal.textContent = `${totals.totalCount} ${totals.totalCount === 1 ? 'item' : 'itens'}`;

    if (!totals.budget) {
      this._dom.budgetText.textContent = 'Nenhum orçamento definido';
      this._dom.budgetBtn.textContent = 'Definir orçamento';
      this._dom.budgetBarWrap.hidden = true;
    } else {
      const clampedPercent = Math.min(totals.budgetUsagePercent, 100);
      const roundedPercent = Math.round(totals.budgetUsagePercent);
      const balance = totals.budgetBalance;

      const statusLabel = balance >= 0
        ? `Restam ${formatCurrency(balance)}`
        : `Excedeu ${formatCurrency(Math.abs(balance))}`;

      this._dom.budgetText.textContent = `Orçamento: ${formatCurrency(totals.budget)} • ${statusLabel} (${roundedPercent}%)`;
      this._dom.budgetBtn.textContent = 'Alterar';
      this._dom.budgetBarWrap.hidden = false;

      this._dom.budgetBarFill.style.width = `${clampedPercent}%`;
      this._dom.budgetBarFill.className = 'budget-bar-fill';

      if (totals.budgetUsagePercent > 100) {
        this._dom.budgetBarFill.classList.add('budget-over');
      } else if (totals.budgetUsagePercent >= 80) {
        this._dom.budgetBarFill.classList.add('budget-warn');
      }
    }

    this._dom.clearDoneBtn.disabled = totals.doneCount === 0;
    this._dom.clearAllBtn.disabled = totals.totalCount === 0;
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
      icon.textContent = '🛒';
      title.textContent = 'Esta lista está vazia';
      hint.textContent = this._permissions.isReadOnly
        ? 'Aguarde um editor ou administrador adicionar itens nesta lista.'
        : 'Adicione o primeiro item acima — você pode deixar o preço em branco para preencher no mercado.';
      li.append(icon, title, hint);
      return li;
    }

    icon.textContent = '🔎';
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

    const qtyAndPrice = document.createElement('span');
    qtyAndPrice.textContent = `${formatQuantity(item.qtd)} ${item.unit} × ${formatCurrency(item.price)}`;

    const subtotal = document.createElement('strong');
    subtotal.className = 'item-subtotal';
    subtotal.textContent = formatCurrency(item.subtotal);

    meta.append(qtyAndPrice, subtotal);

    if (item.price === 0) {
      const noPriceBadge = document.createElement('span');
      noPriceBadge.className = 'no-price-badge';
      noPriceBadge.textContent = 'Sem preço';
      meta.appendChild(noPriceBadge);
    }

    info.append(topRow, meta);
    li.append(checkbox, info);

    if (canEdit) {
      const actions = document.createElement('div');
      actions.className = 'item-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn-icon btn-edit';
      editBtn.textContent = '✎';
      editBtn.setAttribute('aria-label', `Editar ${item.desc}`);
      editBtn.setAttribute('title', 'Editar item');
      editBtn.addEventListener('click', () => this._openEditModal(item));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-icon btn-del';
      delBtn.textContent = '✕';
      delBtn.setAttribute('aria-label', `Remover ${item.desc}`);
      delBtn.setAttribute('title', 'Remover item');
      delBtn.addEventListener('click', () => this._requestRemoveItem(item));

      actions.append(editBtn, delBtn);
      li.appendChild(actions);
    }

    return li;
  }
}
