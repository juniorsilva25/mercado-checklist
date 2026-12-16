/**
 * Modelo de autorização baseada em papéis (RBAC) para listas compartilhadas.
 */

export const LIST_ROLES = Object.freeze(['owner', 'admin', 'editor', 'viewer']);
export const INVITABLE_ROLES = Object.freeze(['viewer', 'editor', 'admin']);

export const ROLE_LABELS = Object.freeze({
  owner: 'Proprietário',
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Somente leitura'
});

export const ROLE_DESCRIPTIONS = Object.freeze({
  viewer: 'Somente leitura — visualiza itens e totais sem modificar a lista.',
  editor: 'Editor de lista — adiciona, edita, marca no carrinho e remove itens.',
  admin: 'Administração compartilhada — gerencia itens, configurações, orçamento e membros.',
  owner: 'Proprietário — controle total sobre a lista, membros e exclusão.'
});

const ROLE_CAPABILITIES = Object.freeze({
  viewer: Object.freeze({
    canRead: true,
    canEditItems: false,
    canManageMembers: false,
    canEditSettings: false,
    canDeleteList: false
  }),
  editor: Object.freeze({
    canRead: true,
    canEditItems: true,
    canManageMembers: false,
    canEditSettings: false,
    canDeleteList: false
  }),
  admin: Object.freeze({
    canRead: true,
    canEditItems: true,
    canManageMembers: true,
    canEditSettings: true,
    canDeleteList: false
  }),
  owner: Object.freeze({
    canRead: true,
    canEditItems: true,
    canManageMembers: true,
    canEditSettings: true,
    canDeleteList: true
  })
});

export class ListPermissions {
  /**
   * Normaliza o papel garantindo menor privilégio ('viewer') para valores desconhecidos.
   * @param {string} role
   * @returns {'owner' | 'admin' | 'editor' | 'viewer'}
   */
  static normalizeRole(role) {
    if (typeof role === 'string' && LIST_ROLES.includes(role)) {
      return role;
    }
    return 'viewer';
  }

  /**
   * Fábrica conveniente a partir do nome do papel.
   * @param {string} role
   * @returns {ListPermissions}
   */
  static fromRole(role) {
    return new ListPermissions(role);
  }

  /**
   * @param {string} role
   */
  constructor(role = 'viewer') {
    this._role = ListPermissions.normalizeRole(role);
    this._caps = ROLE_CAPABILITIES[this._role];
  }

  get role() {
    return this._role;
  }

  get label() {
    return ROLE_LABELS[this._role];
  }

  get description() {
    return ROLE_DESCRIPTIONS[this._role];
  }

  get canRead() {
    return this._caps.canRead;
  }

  get canEditItems() {
    return this._caps.canEditItems;
  }

  get canManageMembers() {
    return this._caps.canManageMembers;
  }

  get canEditSettings() {
    return this._caps.canEditSettings;
  }

  get canDeleteList() {
    return this._caps.canDeleteList;
  }

  get isOwner() {
    return this._role === 'owner';
  }

  get isReadOnly() {
    return !this._caps.canEditItems;
  }

  /**
   * Verifica se o usuário atual pode alterar ou remover um membro com determinado papel.
   * @param {string} targetRole
   * @returns {boolean}
   */
  canModifyMember(targetRole) {
    if (!this.canManageMembers) return false;
    const normalized = ListPermissions.normalizeRole(targetRole);
    if (normalized === 'owner') return false;
    return true;
  }
}
