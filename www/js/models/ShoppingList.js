import { ShoppingItem } from './ShoppingItem.js';
import { DEFAULT_LIST_TYPE, getListStrategy, normalizeListType } from './ListStrategy.js';
import { normalizeText } from '../utils/formatters.js';

export const STATUS_FILTERS = Object.freeze(['all', 'pending', 'done']);

/**
 * Agregado responsável pela gestão da coleção de itens, filtros, busca,
 * ordenação, orçamento e cálculos financeiros/progresso conforme `ListStrategy`.
 */
export class ShoppingList {
  /**
   * @param {ShoppingItem[]} [initialItems]
   * @param {number | null} [budget]
   * @param {{ listType?: string, metadata?: Record<string, unknown> }} [options]
   */
  constructor(initialItems = [], budget = null, options = {}) {
    this._listType = normalizeListType(options.listType ?? DEFAULT_LIST_TYPE);
    this._strategy = getListStrategy(this._listType);
    this._metadata = options.metadata && typeof options.metadata === 'object' && !Array.isArray(options.metadata)
      ? { ...options.metadata }
      : {};

    this._items = Array.isArray(initialItems)
      ? initialItems.filter((item) => item instanceof ShoppingItem)
      : [];
    this._filter = 'all';
    this._searchQuery = '';
    this._categoryFilter = 'all';
    this._budget = this._sanitizeBudget(budget);
  }

  _sanitizeBudget(value) {
    if (value === null || value === undefined || value === '') return null;
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return null;
    return numeric;
  }

  get listType() {
    return this._listType;
  }

  get strategy() {
    return this._strategy;
  }

  get metadata() {
    return { ...this._metadata };
  }

  get items() {
    return [...this._items];
  }

  get filter() {
    return this._filter;
  }

  get searchQuery() {
    return this._searchQuery;
  }

  get categoryFilter() {
    return this._categoryFilter;
  }

  get budget() {
    return this._budget;
  }

  get isEmpty() {
    return this._items.length === 0;
  }

  /**
   * Atualiza metadados específicos da lista (ex.: número de pagantes no Churrasco).
   * @param {Record<string, unknown>} changes
   */
  setMetadata(changes) {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return;
    this._metadata = { ...this._metadata, ...changes };
  }

  /**
   * Define ou limpa o orçamento máximo da compra.
   * @param {number | string | null} value
   */
  setBudget(value) {
    if (value === null || value === undefined || value === '') {
      this._budget = null;
      return;
    }

    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      throw new Error('Informe um valor de orçamento válido e não negativo.');
    }

    this._budget = numeric === 0 ? null : numeric;
  }

  /**
   * @param {'all' | 'pending' | 'done'} filter
   */
  setFilter(filter) {
    if (!STATUS_FILTERS.includes(filter)) return;
    this._filter = filter;
  }

  /**
   * @param {string} query
   */
  setSearchQuery(query) {
    this._searchQuery = typeof query === 'string' ? query : '';
  }

  /**
   * @param {string} category
   */
  setCategoryFilter(category) {
    if (category === 'all' || this._strategy.categories.includes(category)) {
      this._categoryFilter = category;
    }
  }

  /**
   * Adiciona um novo item validado à lista respeitando o `listType`.
   * @param {object} data
   * @returns {ShoppingItem}
   */
  addItem(data) {
    const item = data instanceof ShoppingItem
      ? data
      : new ShoppingItem(data, this._listType);
    this._items.push(item);
    return item;
  }

  /**
   * Busca um item pelo ID.
   * @param {string} id
   * @returns {ShoppingItem | undefined}
   */
  getById(id) {
    return this._items.find((item) => item.id === id);
  }

  /**
   * Edita um item existente.
   * @param {string} id
   * @param {object} changes
   * @returns {ShoppingItem}
   */
  updateItem(id, changes) {
    const item = this.getById(id);
    if (!item) {
      throw new Error('Item não encontrado para edição.');
    }
    item.update(changes);
    return item;
  }

  /**
   * Alterna o status concluído (no carrinho) de um item.
   * @param {string} id
   * @returns {ShoppingItem | null}
   */
  toggleItem(id) {
    const item = this.getById(id);
    if (!item) return null;
    item.toggle();
    return item;
  }

  /**
   * Remove um item pelo ID.
   * @param {string} id
   * @returns {ShoppingItem | null}
   */
  removeItem(id) {
    const index = this._items.findIndex((item) => item.id === id);
    if (index === -1) return null;
    const [removed] = this._items.splice(index, 1);
    return removed;
  }

  /**
   * Remove todos os itens já marcados como concluídos.
   * @returns {number} Quantidade removida.
   */
  clearDone() {
    const before = this._items.length;
    this._items = this._items.filter((item) => !item.done);
    return before - this._items.length;
  }

  /**
   * Limpa completamente a lista de itens.
   * @returns {number} Quantidade removida.
   */
  clearAll() {
    const count = this._items.length;
    this._items = [];
    return count;
  }

  /**
   * Ordena itens priorizando pendentes antes de concluídos, depois categoria da estratégia e descrição.
   * @param {ShoppingItem[]} items
   * @returns {ShoppingItem[]}
   */
  _sortItems(items) {
    const orderedCategories = this._strategy.categories;
    return [...items].sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;

      const catIndexA = orderedCategories.indexOf(a.category);
      const catIndexB = orderedCategories.indexOf(b.category);
      if (catIndexA !== catIndexB) {
        if (catIndexA === -1) return 1;
        if (catIndexB === -1) return -1;
        return catIndexA - catIndexB;
      }

      return a.desc.localeCompare(b.desc, 'pt-BR', { sensitivity: 'base' });
    });
  }

  /**
   * Retorna os itens filtrados por status, categoria e termo de busca, já ordenados.
   * @returns {ShoppingItem[]}
   */
  getFilteredItems() {
    const normalizedQuery = normalizeText(this._searchQuery);

    const filtered = this._items.filter((item) => {
      if (this._filter === 'pending' && item.done) return false;
      if (this._filter === 'done' && !item.done) return false;
      if (this._categoryFilter !== 'all' && item.category !== this._categoryFilter) return false;

      if (normalizedQuery) {
        const matchesDesc = normalizeText(item.desc).includes(normalizedQuery);
        const matchesCategory = normalizeText(item.category).includes(normalizedQuery);
        if (!matchesDesc && !matchesCategory) return false;
      }

      return true;
    });

    return this._sortItems(filtered);
  }

  /**
   * Agrupa todos os itens por categoria na ordem da estratégia (para exportação).
   * @returns {Map<string, ShoppingItem[]>}
   */
  getGroupedByCategory() {
    const groups = new Map();
    const knownCategories = [...this._strategy.categories];

    this._items.forEach((item) => {
      if (!knownCategories.includes(item.category)) {
        knownCategories.push(item.category);
      }
    });

    knownCategories.forEach((category) => {
      const catItems = this._items
        .filter((item) => item.category === category)
        .sort((a, b) => {
          if (a.done !== b.done) return a.done ? 1 : -1;
          return a.desc.localeCompare(b.desc, 'pt-BR', { sensitivity: 'base' });
        });

      if (catItems.length > 0) {
        groups.set(category, catItems);
      }
    });

    return groups;
  }

  /**
   * Calcula totais financeiros separados e métricas de progresso/orçamento.
   */
  getTotals() {
    let inCartTotal = 0;
    let remainingTotal = 0;
    let doneCount = 0;
    let pendingCount = 0;

    this._items.forEach((item) => {
      if (item.done) {
        inCartTotal += item.subtotal;
        doneCount += 1;
      } else {
        remainingTotal += item.subtotal;
        pendingCount += 1;
      }
    });

    const grandTotal = inCartTotal + remainingTotal;
    const budget = this._budget;
    const budgetUsagePercent = budget && budget > 0 ? (grandTotal / budget) * 100 : 0;
    const budgetBalance = budget && budget > 0 ? budget - grandTotal : null;

    return {
      inCartTotal,
      remainingTotal,
      grandTotal,
      totalCount: this._items.length,
      doneCount,
      pendingCount,
      budget,
      budgetUsagePercent,
      budgetBalance
    };
  }

  /**
   * Calcula o resumo contextual da lista conforme sua estratégia (`market`, `bbq`, `travel`, `gifts`).
   */
  getSummary() {
    return this._strategy.computeSummary(this, this._metadata);
  }

  /**
   * Serializa os itens da lista para armazenamento.
   */
  toJSON() {
    return this._items.map((item) => item.toJSON());
  }
}
