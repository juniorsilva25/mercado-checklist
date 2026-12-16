import { formatCurrency } from '../utils/formatters.js';

export const LIST_TYPES = Object.freeze(['market', 'bbq', 'travel', 'gifts']);
export const DEFAULT_LIST_TYPE = 'market';

/**
 * Normaliza o tipo da lista, garantindo fallback seguro para 'market'.
 * @param {string} type
 * @returns {'market' | 'bbq' | 'travel' | 'gifts'}
 */
export function normalizeListType(type) {
  if (typeof type === 'string' && LIST_TYPES.includes(type)) {
    return type;
  }
  return DEFAULT_LIST_TYPE;
}

/**
 * Classe base do padrão Strategy para comportamento polimórfico por tipo de lista.
 */
export class ListStrategy {
  constructor(config) {
    this.type = config.type;
    this.label = config.label;
    this.icon = config.icon;
    this.categories = Object.freeze([...config.categories]);
    this.units = Object.freeze([...config.units]);
    this.defaultCategory = config.defaultCategory || 'Outros';
    this.defaultUnit = config.defaultUnit || this.units[0] || 'UN';
    this.showPrices = Boolean(config.showPrices);
    this.showBudget = Boolean(config.showBudget);
    this.showSplitPerPerson = Boolean(config.showSplitPerPerson);
    this.showBbqGenerator = Boolean(config.showBbqGenerator);
    this.itemPlaceholder = config.itemPlaceholder || 'Ex: Item da lista';
    this.doneFilterLabel = config.doneFilterLabel || 'Concluídos';
    this.clearDoneLabel = config.clearDoneLabel || 'Limpar concluídos';
  }

  /**
   * Calcula os indicadores do cabeçalho de resumo financeiro/progresso.
   * @param {import('./ShoppingList.js').ShoppingList} shoppingList
   * @param {Record<string, unknown>} [_listMetadata]
   */
  computeSummary(shoppingList, _listMetadata = {}) {
    const totals = shoppingList.getTotals();
    return {
      mode: this.type,
      showPrices: this.showPrices,
      showBudget: this.showBudget,
      cards: [
        {
          key: 'primary',
          label: 'Concluídos',
          value: formatCurrency(totals.inCartTotal),
          countLabel: `${totals.doneCount} ${totals.doneCount === 1 ? 'item' : 'itens'}`,
          tone: 'in-cart',
          isCurrency: true
        },
        {
          key: 'secondary',
          label: 'Restante',
          value: formatCurrency(totals.remainingTotal),
          countLabel: `${totals.pendingCount} ${totals.pendingCount === 1 ? 'item' : 'itens'}`,
          tone: 'neutral',
          isCurrency: true
        },
        {
          key: 'tertiary',
          label: 'Estimado',
          value: formatCurrency(totals.grandTotal),
          countLabel: `${totals.totalCount} ${totals.totalCount === 1 ? 'item' : 'itens'}`,
          tone: 'grand-total',
          isCurrency: true
        }
      ],
      ...totals
    };
  }
}

export class MarketStrategy extends ListStrategy {
  constructor() {
    super({
      type: 'market',
      label: 'Mercado',
      icon: '🛒',
      categories: [
        'Hortifruti',
        'Açougue & Frios',
        'Mercearia',
        'Bebidas',
        'Limpeza',
        'Higiene',
        'Outros'
      ],
      units: ['UN', 'KG', 'Gr', 'ML', 'L'],
      defaultCategory: 'Outros',
      defaultUnit: 'UN',
      showPrices: true,
      showBudget: true,
      showSplitPerPerson: false,
      showBbqGenerator: false,
      itemPlaceholder: 'Ex: Arroz integral',
      doneFilterLabel: 'Carrinho',
      clearDoneLabel: 'Limpar carrinho'
    });
  }

  computeSummary(shoppingList) {
    const totals = shoppingList.getTotals();
    return {
      mode: this.type,
      showPrices: true,
      showBudget: true,
      cards: [
        {
          key: 'primary',
          label: 'No Carrinho',
          value: formatCurrency(totals.inCartTotal),
          countLabel: `${totals.doneCount} ${totals.doneCount === 1 ? 'item' : 'itens'}`,
          tone: 'in-cart',
          isCurrency: true
        },
        {
          key: 'secondary',
          label: 'Restante',
          value: formatCurrency(totals.remainingTotal),
          countLabel: `${totals.pendingCount} ${totals.pendingCount === 1 ? 'item' : 'itens'}`,
          tone: 'neutral',
          isCurrency: true
        },
        {
          key: 'tertiary',
          label: 'Estimado',
          value: formatCurrency(totals.grandTotal),
          countLabel: `${totals.totalCount} ${totals.totalCount === 1 ? 'item' : 'itens'}`,
          tone: 'grand-total',
          isCurrency: true
        }
      ],
      ...totals
    };
  }
}

export class BbqStrategy extends ListStrategy {
  constructor() {
    super({
      type: 'bbq',
      label: 'Churrasco',
      icon: '🔥',
      categories: [
        'Carnes',
        'Acompanhamentos',
        'Bebidas',
        'Carvão & Gelo',
        'Descartáveis',
        'Outros'
      ],
      units: ['UN', 'KG', 'Gr', 'ML', 'L', 'PCT'],
      defaultCategory: 'Carnes',
      defaultUnit: 'KG',
      showPrices: true,
      showBudget: true,
      showSplitPerPerson: true,
      showBbqGenerator: true,
      itemPlaceholder: 'Ex: Picanha bovina',
      doneFilterLabel: 'Comprados',
      clearDoneLabel: 'Limpar comprados'
    });
  }

  computeSummary(shoppingList, listMetadata = {}) {
    const totals = shoppingList.getTotals();
    const rawPayers = Number(listMetadata?.bbq?.payers ?? listMetadata?.payers ?? 1);
    const payers = Number.isFinite(rawPayers) && rawPayers >= 1 ? Math.floor(rawPayers) : 1;
    const perPerson = totals.grandTotal / payers;

    return {
      mode: this.type,
      showPrices: true,
      showBudget: true,
      payers,
      perPerson,
      cards: [
        {
          key: 'primary',
          label: 'Comprado',
          value: formatCurrency(totals.inCartTotal),
          countLabel: `${totals.doneCount} ${totals.doneCount === 1 ? 'item' : 'itens'}`,
          tone: 'in-cart',
          isCurrency: true
        },
        {
          key: 'secondary',
          label: 'Total Churrasco',
          value: formatCurrency(totals.grandTotal),
          countLabel: `${totals.totalCount} ${totals.totalCount === 1 ? 'item' : 'itens'}`,
          tone: 'neutral',
          isCurrency: true
        },
        {
          key: 'tertiary',
          label: `Rateio (${payers}p)`,
          value: formatCurrency(perPerson),
          countLabel: `${payers} ${payers === 1 ? 'pagante' : 'pagantes'}`,
          tone: 'grand-total',
          isCurrency: true
        }
      ],
      ...totals
    };
  }
}

export class TravelStrategy extends ListStrategy {
  constructor() {
    super({
      type: 'travel',
      label: 'Viagem',
      icon: '✈️',
      categories: [
        'Documentos',
        'Roupas',
        'Higiene',
        'Eletrônicos',
        'Remédios',
        'Outros'
      ],
      units: ['UN', 'PAR', 'KIT'],
      defaultCategory: 'Roupas',
      defaultUnit: 'UN',
      showPrices: false,
      showBudget: false,
      showSplitPerPerson: false,
      showBbqGenerator: false,
      itemPlaceholder: 'Ex: Passaporte / Carregador',
      doneFilterLabel: 'Na Mala',
      clearDoneLabel: 'Limpar na mala'
    });
  }

  computeSummary(shoppingList) {
    const totals = shoppingList.getTotals();
    const progressPercent = totals.totalCount > 0
      ? Math.round((totals.doneCount / totals.totalCount) * 100)
      : 0;

    return {
      mode: this.type,
      showPrices: false,
      showBudget: false,
      progressPercent,
      cards: [
        {
          key: 'primary',
          label: 'Na Mala',
          value: String(totals.doneCount),
          countLabel: totals.doneCount === 1 ? 'item pronto' : 'itens prontos',
          tone: 'in-cart',
          isCurrency: false
        },
        {
          key: 'secondary',
          label: 'Faltam',
          value: String(totals.pendingCount),
          countLabel: totals.pendingCount === 1 ? 'pendente' : 'pendentes',
          tone: 'neutral',
          isCurrency: false
        },
        {
          key: 'tertiary',
          label: 'Mala Pronta',
          value: `${progressPercent}%`,
          countLabel: `${totals.doneCount}/${totals.totalCount} itens`,
          tone: 'grand-total',
          isCurrency: false
        }
      ],
      ...totals
    };
  }
}

export class GiftsStrategy extends ListStrategy {
  constructor() {
    super({
      type: 'gifts',
      label: 'Presentes',
      icon: '🎁',
      categories: [
        'Família',
        'Amigos',
        'Parceiro(a)',
        'Crianças',
        'Amigo Secreto',
        'Outros'
      ],
      units: ['UN', 'KIT'],
      defaultCategory: 'Família',
      defaultUnit: 'UN',
      showPrices: true,
      showBudget: true,
      showSplitPerPerson: false,
      showBbqGenerator: false,
      itemPlaceholder: 'Ex: Livro para Ana',
      doneFilterLabel: 'Comprados',
      clearDoneLabel: 'Limpar comprados'
    });
  }

  computeSummary(shoppingList) {
    const totals = shoppingList.getTotals();
    return {
      mode: this.type,
      showPrices: true,
      showBudget: true,
      cards: [
        {
          key: 'primary',
          label: 'Comprados',
          value: formatCurrency(totals.inCartTotal),
          countLabel: `${totals.doneCount} de ${totals.totalCount}`,
          tone: 'in-cart',
          isCurrency: true
        },
        {
          key: 'secondary',
          label: 'A Comprar',
          value: formatCurrency(totals.remainingTotal),
          countLabel: `${totals.pendingCount} ${totals.pendingCount === 1 ? 'restante' : 'restantes'}`,
          tone: 'neutral',
          isCurrency: true
        },
        {
          key: 'tertiary',
          label: 'Total Presentes',
          value: formatCurrency(totals.grandTotal),
          countLabel: `${totals.totalCount} ${totals.totalCount === 1 ? 'presente' : 'presentes'}`,
          tone: 'grand-total',
          isCurrency: true
        }
      ],
      ...totals
    };
  }
}

const STRATEGIES = Object.freeze({
  market: new MarketStrategy(),
  bbq: new BbqStrategy(),
  travel: new TravelStrategy(),
  gifts: new GiftsStrategy()
});

/**
 * Retorna a instância concreta de estratégia para o tipo de lista.
 * @param {string} [type]
 * @returns {ListStrategy}
 */
export function getListStrategy(type = DEFAULT_LIST_TYPE) {
  return STRATEGIES[normalizeListType(type)];
}

/**
 * Retorna todas as estratégias disponíveis na ordem de exibição.
 * @returns {ListStrategy[]}
 */
export function getAllListStrategies() {
  return LIST_TYPES.map((type) => STRATEGIES[type]);
}
