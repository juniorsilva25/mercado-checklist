import { DEFAULT_LIST_TYPE, getListStrategy, normalizeListType } from './ListStrategy.js';

/**
 * Entidade de domínio que representa um item da lista (polimórfica por `listType`).
 */

export const ALLOWED_UNITS = Object.freeze(['UN', 'KG', 'Gr', 'ML', 'L']);

export const CATEGORIES = Object.freeze([
  'Hortifruti',
  'Açougue & Frios',
  'Mercearia',
  'Bebidas',
  'Limpeza',
  'Higiene',
  'Outros'
]);

export const DEFAULT_UNIT = 'UN';
export const DEFAULT_CATEGORY = 'Outros';

const MAX_PRICE_HISTORY_ENTRIES = 5;

/**
 * Gera um identificador único com fallback caso crypto.randomUUID não esteja disponível.
 * @returns {string}
 */
function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `item_${Date.now()}_${randomPart}`;
}

/**
 * Clona e higieniza o objeto `metadata` garantindo objeto plano seguro.
 * @param {unknown} rawMetadata
 * @returns {Record<string, unknown>}
 */
function sanitizeMetadata(rawMetadata) {
  if (!rawMetadata || typeof rawMetadata !== 'object' || Array.isArray(rawMetadata)) {
    return {};
  }

  try {
    const cloned = JSON.parse(JSON.stringify(rawMetadata));
    if (Array.isArray(cloned.priceHistory)) {
      cloned.priceHistory = cloned.priceHistory
        .filter((entry) => (
          entry
          && typeof entry === 'object'
          && Number.isFinite(Number(entry.price))
          && Number(entry.price) > 0
          && typeof entry.recordedAt === 'string'
        ))
        .map((entry) => ({
          price: Number(entry.price),
          recordedAt: entry.recordedAt
        }))
        .slice(-MAX_PRICE_HISTORY_ENTRIES);
    }
    return cloned;
  } catch {
    return {};
  }
}

export class ShoppingItem {
  /**
   * Valida e normaliza os dados de um item conforme a estratégia do tipo de lista.
   * @param {object} data
   * @param {string} [listType]
   * @returns {{ desc: string, qtd: number, unit: string, price: number, category: string }}
   */
  static validate(data, listType = DEFAULT_LIST_TYPE) {
    if (!data || typeof data !== 'object') {
      throw new Error('Dados do item inválidos.');
    }

    const strategy = getListStrategy(listType);

    const desc = typeof data.desc === 'string' ? data.desc.trim() : '';
    if (!desc) {
      throw new Error('Informe o nome do item.');
    }

    const qtd = Number(data.qtd);
    if (!Number.isFinite(qtd) || qtd <= 0) {
      throw new Error('Informe uma quantidade maior que zero.');
    }

    const rawPrice = data.price === '' || data.price === null || data.price === undefined
      ? 0
      : Number(data.price);

    if (!Number.isFinite(rawPrice) || rawPrice < 0) {
      throw new Error('O preço não pode ser negativo.');
    }

    const unit = data.unit ?? strategy.defaultUnit;
    if (!strategy.units.includes(unit)) {
      throw new Error(`Unidade inválida: "${unit}".`);
    }

    const category = data.category ?? strategy.defaultCategory;
    if (!strategy.categories.includes(category)) {
      throw new Error(`Categoria inválida: "${category}".`);
    }

    return {
      desc,
      qtd,
      unit,
      price: rawPrice,
      category
    };
  }

  /**
   * Cria um ShoppingItem tolerando registros legados (sem id, category, createdAt ou metadata).
   * Retorna null caso o registro esteja corrompido.
   * @param {unknown} raw
   * @param {string} [listType]
   * @returns {ShoppingItem | null}
   */
  static fromRaw(raw, listType = DEFAULT_LIST_TYPE) {
    if (!raw || typeof raw !== 'object') return null;

    const normalizedType = normalizeListType(listType);
    const strategy = getListStrategy(normalizedType);

    try {
      const unit = strategy.units.includes(raw.unit) ? raw.unit : strategy.defaultUnit;
      const category = strategy.categories.includes(raw.category) ? raw.category : strategy.defaultCategory;
      const createdAt = typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt))
        ? raw.createdAt
        : new Date().toISOString();

      return new ShoppingItem(
        {
          id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId(),
          desc: raw.desc,
          qtd: raw.qtd,
          unit,
          price: raw.price ?? 0,
          category,
          done: Boolean(raw.done),
          createdAt,
          metadata: sanitizeMetadata(raw.metadata)
        },
        normalizedType
      );
    } catch {
      return null;
    }
  }

  /**
   * @param {object} data
   * @param {string} [listType]
   */
  constructor(data, listType = data?.listType ?? DEFAULT_LIST_TYPE) {
    this._listType = normalizeListType(listType);
    const validated = ShoppingItem.validate(data, this._listType);

    this.id = typeof data.id === 'string' && data.id.trim() ? data.id.trim() : generateId();
    this.desc = validated.desc;
    this.qtd = validated.qtd;
    this.unit = validated.unit;
    this.price = validated.price;
    this.category = validated.category;
    this.done = Boolean(data.done);
    this.createdAt = typeof data.createdAt === 'string' && data.createdAt
      ? data.createdAt
      : new Date().toISOString();
    this.metadata = sanitizeMetadata(data.metadata);
  }

  /**
   * Subtotal calculado dinamicamente.
   * @returns {number}
   */
  get subtotal() {
    return this.qtd * this.price;
  }

  /**
   * Retorna cópia do histórico de preços registrados ao concluir o item.
   * @returns {Array<{ price: number, recordedAt: string }>}
   */
  get priceHistory() {
    return Array.isArray(this.metadata.priceHistory)
      ? [...this.metadata.priceHistory]
      : [];
  }

  /**
   * Retorna o último preço registrado no histórico (ou null se não houver).
   * @returns {{ price: number, recordedAt: string } | null}
   */
  get lastPriceRecord() {
    const history = this.priceHistory;
    return history.length > 0 ? history[history.length - 1] : null;
  }

  /**
   * Atualiza atributos do item de forma atômica após validação.
   * @param {Partial<{ desc: string, qtd: number, unit: string, price: number, category: string, done: boolean, metadata: Record<string, unknown> }>} changes
   */
  update(changes) {
    const merged = {
      desc: changes.desc !== undefined ? changes.desc : this.desc,
      qtd: changes.qtd !== undefined ? changes.qtd : this.qtd,
      unit: changes.unit !== undefined ? changes.unit : this.unit,
      price: changes.price !== undefined ? changes.price : this.price,
      category: changes.category !== undefined ? changes.category : this.category
    };

    const validated = ShoppingItem.validate(merged, this._listType);

    this.desc = validated.desc;
    this.qtd = validated.qtd;
    this.unit = validated.unit;
    this.price = validated.price;
    this.category = validated.category;

    if (changes.done !== undefined) {
      this.done = Boolean(changes.done);
    }

    if (changes.metadata !== undefined) {
      this.metadata = sanitizeMetadata({ ...this.metadata, ...changes.metadata });
    }
  }

  /**
   * Alterna o estado de concluído e registra o preço no histórico (`metadata.priceHistory`)
   * quando marcado como concluído com `price > 0` (mantendo os últimos 5 registros).
   * @returns {boolean}
   */
  toggle() {
    this.done = !this.done;

    if (this.done && this.price > 0) {
      const history = Array.isArray(this.metadata.priceHistory)
        ? [...this.metadata.priceHistory]
        : [];
      history.push({
        price: this.price,
        recordedAt: new Date().toISOString()
      });
      this.metadata = {
        ...this.metadata,
        priceHistory: history.slice(-MAX_PRICE_HISTORY_ENTRIES)
      };
    }

    return this.done;
  }

  /**
   * Serializa a entidade para persistência JSON.
   * Inclui `metadata` somente quando preenchido para retrocompatibilidade estrita.
   */
  toJSON() {
    const serialized = {
      id: this.id,
      desc: this.desc,
      qtd: this.qtd,
      unit: this.unit,
      price: this.price,
      category: this.category,
      done: this.done,
      createdAt: this.createdAt
    };

    if (this.metadata && Object.keys(this.metadata).length > 0) {
      serialized.metadata = sanitizeMetadata(this.metadata);
    }

    return serialized;
  }
}
