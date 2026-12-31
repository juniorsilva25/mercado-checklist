import { ShoppingItem } from '../models/ShoppingItem.js';
import { ListPermissions } from '../models/ListPermissions.js';
import { DEFAULT_LIST_TYPE, normalizeListType } from '../models/ListStrategy.js';

const DEFAULT_ITEMS_KEY = 'mercado_list';
const DEFAULT_SETTINGS_KEY = 'mercado_settings';
const DEFAULT_LISTS_KEY = 'mercado_lists_v2';

function generateLocalId(prefix = 'list') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Contrato base de persistência (Padrão Repository / Dependency Inversion Principle).
 */
export class StorageRepository {
  loadItems() {
    throw new Error('Método loadItems() deve ser implementado pela subclasse.');
  }

  saveItems(_items) {
    throw new Error('Método saveItems() deve ser implementado pela subclasse.');
  }

  loadSettings() {
    throw new Error('Método loadSettings() deve ser implementado pela subclasse.');
  }

  saveSettings(_settings) {
    throw new Error('Método saveSettings() deve ser implementado pela subclasse.');
  }

  async getLists() {
    throw new Error('Método getLists() deve ser implementado pela subclasse.');
  }

  async createList(_data) {
    throw new Error('Método createList() deve ser implementado pela subclasse.');
  }

  async updateList(_listId, _changes) {
    throw new Error('Método updateList() deve ser implementado pela subclasse.');
  }

  async deleteList(_listId) {
    throw new Error('Método deleteList() deve ser implementado pela subclasse.');
  }

  async loadListItems(_listId) {
    throw new Error('Método loadListItems() deve ser implementado pela subclasse.');
  }

  async addListItem(_listId, _item) {
    throw new Error('Método addListItem() deve ser implementado pela subclasse.');
  }

  async addListItemsBatch(_listId, _items) {
    throw new Error('Método addListItemsBatch() deve ser implementado pela subclasse.');
  }

  async updateListItem(_listId, _item) {
    throw new Error('Método updateListItem() deve ser implementado pela subclasse.');
  }

  async removeListItem(_listId, _itemId) {
    throw new Error('Método removeListItem() deve ser implementado pela subclasse.');
  }

  async clearDoneItems(_listId) {
    throw new Error('Método clearDoneItems() deve ser implementado pela subclasse.');
  }

  async clearAllItems(_listId) {
    throw new Error('Método clearAllItems() deve ser implementado pela subclasse.');
  }

  async getDashboardData() {
    throw new Error('Método getDashboardData() deve ser implementado pela subclasse.');
  }

  async duplicateList(_sourceListId, _customName) {
    throw new Error('Método duplicateList() deve ser implementado pela subclasse.');
  }

  async getMembers(_listId) {
    return [];
  }

  async createInvite(_listId, _role) {
    throw new Error('Convites exigem modo nuvem autenticado.');
  }

  async updateMemberRole(_listId, _userId, _role) {
    throw new Error('Gestão de membros exige modo nuvem autenticado.');
  }

  async removeMember(_listId, _userId) {
    throw new Error('Gestão de membros exige modo nuvem autenticado.');
  }

  async acceptInvite(_token) {
    throw new Error('Aceite de convite exige modo nuvem autenticado.');
  }

  subscribeToList(_listId, _onChange) {
    return () => {};
  }

  getCurrentUser() {
    return null;
  }

  isCloudConfigured() {
    return false;
  }

  isAuthenticated() {
    return false;
  }
}

/**
 * Implementação local usando localStorage com suporte a múltiplas listas,
 * migração automática de dados legados (`mercado_list`), try/catch e fallback em memória.
 */
export class LocalStorageRepository extends StorageRepository {
  /**
   * @param {{ itemsKey?: string, settingsKey?: string, listsKey?: string, storage?: Storage }} [options]
   */
  constructor(options = {}) {
    super();
    this._itemsKey = options.itemsKey || DEFAULT_ITEMS_KEY;
    this._settingsKey = options.settingsKey || DEFAULT_SETTINGS_KEY;
    this._listsKey = options.listsKey || DEFAULT_LISTS_KEY;
    this._storage = options.storage ?? (typeof window !== 'undefined' ? window.localStorage : null);

    this._memoryItems = [];
    this._memorySettings = { theme: null, budget: null, activeListId: null };
    this._memoryLists = null;
    this._usingMemoryFallback = false;
  }

  get isUsingMemoryFallback() {
    return this._usingMemoryFallback;
  }

  _needsMigration(raw) {
    if (!raw || typeof raw !== 'object') return true;
    return !raw.id || !raw.category || !raw.createdAt;
  }

  _readJson(key) {
    if (!this._storage) {
      this._usingMemoryFallback = true;
      return { ok: false, value: null, missing: true };
    }
    try {
      const raw = this._storage.getItem(key);
      if (raw === null) return { ok: true, value: null, missing: true };
      return { ok: true, value: JSON.parse(raw), missing: false };
    } catch (error) {
      console.error(`Erro ao ler "${key}" no localStorage:`, error);
      this._usingMemoryFallback = true;
      return { ok: false, value: null, missing: false, error };
    }
  }

  _writeJson(key, value) {
    if (!this._storage) {
      this._usingMemoryFallback = true;
      return false;
    }
    try {
      this._storage.setItem(key, JSON.stringify(value));
      this._usingMemoryFallback = false;
      return true;
    } catch (error) {
      console.error(`Erro ao salvar "${key}" no localStorage:`, error);
      this._usingMemoryFallback = true;
      return false;
    }
  }

  /**
   * Carrega itens legados da chave `mercado_list` (retrocompatibilidade).
   */
  loadItems() {
    if (!this._storage) {
      this._usingMemoryFallback = true;
      return {
        items: this._memoryItems.map((raw) => ShoppingItem.fromRaw(raw)).filter(Boolean),
        migrated: false,
        recoveredFromError: false
      };
    }

    try {
      const serialized = this._storage.getItem(this._itemsKey);
      if (!serialized) {
        return { items: [], migrated: false, recoveredFromError: false };
      }

      const parsed = JSON.parse(serialized);
      if (!Array.isArray(parsed)) {
        console.warn('Formato inválido detectado em localStorage. Restaurando lista vazia.');
        this._memoryItems = [];
        return { items: [], migrated: false, recoveredFromError: true };
      }

      let migrated = false;
      const items = [];

      parsed.forEach((raw) => {
        if (this._needsMigration(raw)) migrated = true;
        const item = ShoppingItem.fromRaw(raw);
        if (item) {
          items.push(item);
        } else {
          migrated = true;
        }
      });

      this._memoryItems = items.map((item) => item.toJSON());

      if (migrated) {
        this.saveItems(items);
      }

      return { items, migrated, recoveredFromError: false };
    } catch (error) {
      console.error('Erro ao ler itens do localStorage. Ativando fallback seguro:', error);
      this._usingMemoryFallback = true;
      return {
        items: this._memoryItems.map((raw) => ShoppingItem.fromRaw(raw)).filter(Boolean),
        migrated: false,
        recoveredFromError: true
      };
    }
  }

  saveItems(items) {
    const payload = Array.isArray(items)
      ? items.map((item) => (typeof item.toJSON === 'function' ? item.toJSON() : item))
      : [];
    this._memoryItems = payload;
    return this._writeJson(this._itemsKey, payload);
  }

  loadSettings() {
    if (!this._storage) {
      return { ...this._memorySettings };
    }

    const result = this._readJson(this._settingsKey);
    if (!result.ok || !result.value || typeof result.value !== 'object') {
      return { ...this._memorySettings };
    }

    const parsed = result.value;
    const theme = parsed.theme === 'dark' || parsed.theme === 'light' ? parsed.theme : null;
    const numericBudget = Number(parsed.budget);
    const budget = Number.isFinite(numericBudget) && numericBudget > 0 ? numericBudget : null;
    const activeListId = typeof parsed.activeListId === 'string' && parsed.activeListId
      ? parsed.activeListId
      : null;

    this._memorySettings = { theme, budget, activeListId };
    return { ...this._memorySettings };
  }

  saveSettings(settings) {
    const next = {
      theme: settings.theme === 'dark' || settings.theme === 'light'
        ? settings.theme
        : this._memorySettings.theme,
      budget: settings.budget !== undefined ? settings.budget : this._memorySettings.budget,
      activeListId: settings.activeListId !== undefined
        ? settings.activeListId
        : this._memorySettings.activeListId
    };

    this._memorySettings = next;
    return this._writeJson(this._settingsKey, next);
  }

  /**
   * Carrega/inicializa estrutura multi-lista local, migrando itens de `mercado_list` se existirem.
   */
  _ensureListsStore() {
    if (Array.isArray(this._memoryLists) && this._memoryLists.length > 0) {
      return { lists: this._memoryLists, migrated: false, recoveredFromError: false };
    }

    const stored = this._readJson(this._listsKey);
    if (stored.ok && Array.isArray(stored.value) && stored.value.length > 0) {
      this._memoryLists = stored.value.map((list) => {
        const listType = normalizeListType(list.listType || list.list_type || DEFAULT_LIST_TYPE);
        const metadata = list.metadata && typeof list.metadata === 'object' && !Array.isArray(list.metadata)
          ? { ...list.metadata }
          : {};
        return {
          id: typeof list.id === 'string' && list.id ? list.id : generateLocalId('list'),
          name: typeof list.name === 'string' && list.name.trim() ? list.name.trim() : 'Compras do Mês',
          listType,
          metadata,
          budget: Number.isFinite(Number(list.budget)) && Number(list.budget) > 0 ? Number(list.budget) : null,
          role: ListPermissions.normalizeRole(list.role || 'owner'),
          isShared: Boolean(list.isShared),
          ownerId: list.ownerId || 'local-user',
          createdAt: list.createdAt || new Date().toISOString(),
          updatedAt: list.updatedAt || list.createdAt || new Date().toISOString(),
          items: Array.isArray(list.items)
            ? list.items.map((raw) => ShoppingItem.fromRaw(raw, listType)).filter(Boolean).map((i) => i.toJSON())
            : []
        };
      });
      return { lists: this._memoryLists, migrated: false, recoveredFromError: false };
    }

    // Migração automática da lista única legada (`mercado_list`)
    const legacy = this.loadItems();
    const settings = this.loadSettings();
    const defaultList = {
      id: generateLocalId('list'),
      name: 'Compras do Mês',
      listType: DEFAULT_LIST_TYPE,
      metadata: {},
      budget: settings.budget,
      role: 'owner',
      isShared: false,
      ownerId: 'local-user',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      items: legacy.items.map((item) => item.toJSON())
    };

    this._memoryLists = [defaultList];
    this._persistListsStore();

    return {
      lists: this._memoryLists,
      migrated: legacy.migrated || legacy.items.length > 0,
      recoveredFromError: legacy.recoveredFromError || (!stored.ok && !stored.missing)
    };
  }

  _persistListsStore() {
    if (!Array.isArray(this._memoryLists)) return false;
    return this._writeJson(this._listsKey, this._memoryLists);
  }

  _toListSummary(list) {
    return {
      id: list.id,
      name: list.name,
      listType: normalizeListType(list.listType || DEFAULT_LIST_TYPE),
      metadata: list.metadata && typeof list.metadata === 'object' ? { ...list.metadata } : {},
      budget: list.budget,
      role: list.role,
      isShared: list.isShared,
      ownerId: list.ownerId,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt || list.createdAt,
      itemCount: Array.isArray(list.items) ? list.items.length : 0
    };
  }

  async getLists() {
    const { lists } = this._ensureListsStore();
    return lists.map((list) => this._toListSummary(list));
  }

  async createList({ name, budget = null, listType = DEFAULT_LIST_TYPE, metadata = {} }) {
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (!cleanName) {
      throw new Error('Informe um nome válido para a nova lista.');
    }

    const numericBudget = budget === null || budget === '' || budget === undefined
      ? null
      : Number(budget);

    if (numericBudget !== null && (!Number.isFinite(numericBudget) || numericBudget < 0)) {
      throw new Error('O orçamento inicial não pode ser negativo.');
    }

    const normalizedType = normalizeListType(listType);
    const safeMetadata = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
      ? { ...metadata }
      : {};

    const { lists } = this._ensureListsStore();
    const nowIso = new Date().toISOString();
    const created = {
      id: generateLocalId('list'),
      name: cleanName,
      listType: normalizedType,
      metadata: safeMetadata,
      budget: numericBudget && numericBudget > 0 ? numericBudget : null,
      role: 'owner',
      isShared: false,
      ownerId: 'local-user',
      createdAt: nowIso,
      updatedAt: nowIso,
      items: []
    };

    lists.push(created);
    this._persistListsStore();
    return this._toListSummary(created);
  }

  async updateList(listId, changes) {
    const { lists } = this._ensureListsStore();
    const target = lists.find((l) => l.id === listId);
    if (!target) {
      throw new Error('Lista não encontrada.');
    }

    if (changes.name !== undefined) {
      const cleanName = typeof changes.name === 'string' ? changes.name.trim() : '';
      if (!cleanName) throw new Error('O nome da lista não pode ficar vazio.');
      target.name = cleanName;
    }

    if (changes.listType !== undefined) {
      target.listType = normalizeListType(changes.listType);
    }

    if (changes.metadata !== undefined && changes.metadata && typeof changes.metadata === 'object' && !Array.isArray(changes.metadata)) {
      target.metadata = { ...(target.metadata || {}), ...changes.metadata };
    }

    if (changes.budget !== undefined) {
      if (changes.budget === null || changes.budget === '') {
        target.budget = null;
      } else {
        const numeric = Number(changes.budget);
        if (!Number.isFinite(numeric) || numeric < 0) {
          throw new Error('O orçamento não pode ser negativo.');
        }
        target.budget = numeric === 0 ? null : numeric;
      }
    }

    target.updatedAt = new Date().toISOString();
    this._persistListsStore();
    return this._toListSummary(target);
  }

  async deleteList(listId) {
    const { lists } = this._ensureListsStore();
    if (lists.length <= 1) {
      throw new Error('Você precisa manter pelo menos uma lista ativa.');
    }

    const index = lists.findIndex((l) => l.id === listId);
    if (index === -1) {
      throw new Error('Lista não encontrada.');
    }

    lists.splice(index, 1);
    this._persistListsStore();
    return true;
  }

  async loadListItems(listId) {
    const { lists, migrated, recoveredFromError } = this._ensureListsStore();
    const target = lists.find((l) => l.id === listId) || lists[0];
    const listType = normalizeListType(target.listType || DEFAULT_LIST_TYPE);

    const items = (target.items || [])
      .map((raw) => ShoppingItem.fromRaw(raw, listType))
      .filter(Boolean);

    return { items, migrated, recoveredFromError };
  }

  async addListItem(listId, item) {
    const { lists } = this._ensureListsStore();
    const target = lists.find((l) => l.id === listId);
    if (!target) throw new Error('Lista não encontrada.');

    const listType = normalizeListType(target.listType || DEFAULT_LIST_TYPE);
    const serialized = item instanceof ShoppingItem
      ? item.toJSON()
      : new ShoppingItem(item, listType).toJSON();
    target.items.push(serialized);
    target.updatedAt = new Date().toISOString();
    this._persistListsStore();
    return ShoppingItem.fromRaw(serialized, listType);
  }

  async addListItemsBatch(listId, items) {
    const { lists } = this._ensureListsStore();
    const target = lists.find((l) => l.id === listId);
    if (!target) throw new Error('Lista não encontrada.');
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Informe pelo menos um item válido para importação.');
    }

    const listType = normalizeListType(target.listType || DEFAULT_LIST_TYPE);
    const validated = items.map((item) => (
      item instanceof ShoppingItem ? item : new ShoppingItem(item, listType)
    ));

    validated.forEach((valid) => {
      target.items.push(valid.toJSON());
    });
    target.updatedAt = new Date().toISOString();
    this._persistListsStore();

    return validated.map((valid) => ShoppingItem.fromRaw(valid.toJSON(), listType));
  }

  async updateListItem(listId, item) {
    const { lists } = this._ensureListsStore();
    const target = lists.find((l) => l.id === listId);
    if (!target) throw new Error('Lista não encontrada.');

    const listType = normalizeListType(target.listType || DEFAULT_LIST_TYPE);
    const serialized = item instanceof ShoppingItem ? item.toJSON() : item;
    const idx = target.items.findIndex((i) => i.id === serialized.id);
    if (idx === -1) throw new Error('Item não encontrado.');

    target.items[idx] = serialized;
    target.updatedAt = new Date().toISOString();
    this._persistListsStore();
    return ShoppingItem.fromRaw(serialized, listType);
  }

  async removeListItem(listId, itemId) {
    const { lists } = this._ensureListsStore();
    const target = lists.find((l) => l.id === listId);
    if (!target) throw new Error('Lista não encontrada.');

    target.items = target.items.filter((i) => i.id !== itemId);
    target.updatedAt = new Date().toISOString();
    this._persistListsStore();
    return true;
  }

  async clearDoneItems(listId) {
    const { lists } = this._ensureListsStore();
    const target = lists.find((l) => l.id === listId);
    if (!target) throw new Error('Lista não encontrada.');

    const before = target.items.length;
    target.items = target.items.filter((i) => !i.done);
    target.updatedAt = new Date().toISOString();
    this._persistListsStore();
    return before - target.items.length;
  }

  async clearAllItems(listId) {
    const { lists } = this._ensureListsStore();
    const target = lists.find((l) => l.id === listId);
    if (!target) throw new Error('Lista não encontrada.');

    const count = target.items.length;
    target.items = [];
    target.updatedAt = new Date().toISOString();
    this._persistListsStore();
    return count;
  }

  async getDashboardData() {
    const { lists } = this._ensureListsStore();
    const itemsByListId = {};

    const summaries = lists.map((list) => {
      const listType = normalizeListType(list.listType || DEFAULT_LIST_TYPE);
      itemsByListId[list.id] = (list.items || [])
        .map((raw) => ShoppingItem.fromRaw(raw, listType))
        .filter(Boolean);
      return this._toListSummary(list);
    });

    return { lists: summaries, itemsByListId };
  }

  async duplicateList(sourceListId, customName) {
    const { lists } = this._ensureListsStore();
    const source = lists.find((l) => l.id === sourceListId);
    if (!source) {
      throw new Error('Lista de origem não encontrada para duplicação.');
    }

    const listType = normalizeListType(source.listType || DEFAULT_LIST_TYPE);
    const nextName = typeof customName === 'string' && customName.trim()
      ? customName.trim()
      : `${source.name} (Cópia)`;

    const clonedMetadata = source.metadata && typeof source.metadata === 'object'
      ? JSON.parse(JSON.stringify(source.metadata))
      : {};

    const nowIso = new Date().toISOString();
    const clonedItems = (source.items || [])
      .map((raw) => {
        const parsed = ShoppingItem.fromRaw(raw, listType);
        if (!parsed) return null;
        const rawJson = parsed.toJSON();
        const clonedItemMeta = rawJson.metadata && typeof rawJson.metadata === 'object'
          ? JSON.parse(JSON.stringify(rawJson.metadata))
          : {};
        const freshItem = new ShoppingItem(
          {
            desc: rawJson.desc,
            qtd: rawJson.qtd,
            unit: rawJson.unit,
            price: rawJson.price,
            category: rawJson.category,
            done: false,
            createdAt: nowIso,
            metadata: clonedItemMeta
          },
          listType
        );
        return freshItem.toJSON();
      })
      .filter(Boolean);

    const duplicated = {
      id: generateLocalId('list'),
      name: nextName,
      listType,
      metadata: clonedMetadata,
      budget: source.budget !== null && source.budget !== undefined ? Number(source.budget) : null,
      role: 'owner',
      isShared: false,
      ownerId: 'local-user',
      createdAt: nowIso,
      updatedAt: nowIso,
      items: clonedItems
    };

    lists.push(duplicated);
    this._persistListsStore();
    return this._toListSummary(duplicated);
  }

  async getMembers(_listId) {
    return [
      {
        userId: 'local-user',
        fullName: 'Visitante (Você)',
        email: 'Modo Local — Offline',
        role: 'owner',
        isOwner: true
      }
    ];
  }
}
