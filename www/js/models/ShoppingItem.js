/**
 * Entidade de domínio que representa um item da lista de supermercado.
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

export class ShoppingItem {
  /**
   * Valida e normaliza os dados de um item antes de criar ou atualizar.
   * @param {object} data
   * @returns {{ desc: string, qtd: number, unit: string, price: number, category: string }}
   */
  static validate(data) {
    if (!data || typeof data !== 'object') {
      throw new Error('Dados do item inválidos.');
    }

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

    const unit = data.unit ?? DEFAULT_UNIT;
    if (!ALLOWED_UNITS.includes(unit)) {
      throw new Error(`Unidade inválida: "${unit}".`);
    }

    const category = data.category ?? DEFAULT_CATEGORY;
    if (!CATEGORIES.includes(category)) {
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
   * Cria um ShoppingItem tolerando registros legados (sem id, category ou createdAt).
   * Retorna null caso o registro esteja corrompido.
   * @param {unknown} raw
   * @returns {ShoppingItem | null}
   */
  static fromRaw(raw) {
    if (!raw || typeof raw !== 'object') return null;

    try {
      const unit = ALLOWED_UNITS.includes(raw.unit) ? raw.unit : DEFAULT_UNIT;
      const category = CATEGORIES.includes(raw.category) ? raw.category : DEFAULT_CATEGORY;
      const createdAt = typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt))
        ? raw.createdAt
        : new Date().toISOString();

      return new ShoppingItem({
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId(),
        desc: raw.desc,
        qtd: raw.qtd,
        unit,
        price: raw.price ?? 0,
        category,
        done: Boolean(raw.done),
        createdAt
      });
    } catch {
      return null;
    }
  }

  /**
   * @param {object} data
   */
  constructor(data) {
    const validated = ShoppingItem.validate(data);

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
  }

  /**
   * Subtotal calculado dinamicamente.
   * @returns {number}
   */
  get subtotal() {
    return this.qtd * this.price;
  }

  /**
   * Atualiza atributos do item de forma atômica após validação.
   * @param {Partial<{ desc: string, qtd: number, unit: string, price: number, category: string, done: boolean }>} changes
   */
  update(changes) {
    const merged = {
      desc: changes.desc !== undefined ? changes.desc : this.desc,
      qtd: changes.qtd !== undefined ? changes.qtd : this.qtd,
      unit: changes.unit !== undefined ? changes.unit : this.unit,
      price: changes.price !== undefined ? changes.price : this.price,
      category: changes.category !== undefined ? changes.category : this.category
    };

    const validated = ShoppingItem.validate(merged);

    this.desc = validated.desc;
    this.qtd = validated.qtd;
    this.unit = validated.unit;
    this.price = validated.price;
    this.category = validated.category;

    if (changes.done !== undefined) {
      this.done = Boolean(changes.done);
    }
  }

  /**
   * Alterna o estado de concluído (no carrinho).
   * @returns {boolean}
   */
  toggle() {
    this.done = !this.done;
    return this.done;
  }

  /**
   * Serializa a entidade para persistência JSON.
   */
  toJSON() {
    return {
      id: this.id,
      desc: this.desc,
      qtd: this.qtd,
      unit: this.unit,
      price: this.price,
      category: this.category,
      done: this.done,
      createdAt: this.createdAt
    };
  }
}
