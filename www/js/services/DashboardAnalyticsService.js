import { DEFAULT_LIST_TYPE, getListStrategy, normalizeListType } from '../models/ListStrategy.js';

export const SUPPORTED_PERIODS = Object.freeze([3, 6, 12]);
export const DEFAULT_PERIOD = 6;

const MONTH_SHORT_PT = Object.freeze([
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'
]);

/**
 * Normaliza o período de análise para 3, 6 ou 12 meses.
 * @param {number|string} period
 * @returns {3 | 6 | 12}
 */
export function normalizePeriod(period) {
  const numeric = Number(period);
  if (SUPPORTED_PERIODS.includes(numeric)) {
    return /** @type {3 | 6 | 12} */ (numeric);
  }
  return DEFAULT_PERIOD;
}

function roundCurrency(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Converte uma entrada de data em instância Date válida ou null.
 * @param {Date|string|number|null|undefined} input
 * @returns {Date | null}
 */
function parseSafeDate(input) {
  if (!input) return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  const parsed = new Date(input);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Converte data para chave mensal `YYYY-MM`.
 * @param {Date|string|number|null|undefined} input
 * @returns {string | null}
 */
export function toMonthKey(input) {
  if (typeof input === 'string' && /^\d{4}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const date = parseSafeDate(input);
  if (!date) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Formata uma chave `YYYY-MM` em rótulo curto legível em pt-BR (ex.: `Jun/26`).
 * @param {string} monthKey
 * @param {{ includeYear?: boolean }} [options]
 * @returns {string}
 */
export function formatMonthLabel(monthKey, { includeYear = true } = {}) {
  if (typeof monthKey !== 'string' || !/^\d{4}-\d{2}$/.test(monthKey)) {
    return '';
  }
  const [yearStr, monthStr] = monthKey.split('-');
  const monthIdx = Number(monthStr) - 1;
  const shortName = MONTH_SHORT_PT[monthIdx] || monthStr;
  if (!includeYear) return shortName;
  return `${shortName}/${yearStr.slice(-2)}`;
}

/**
 * Formata uma data no padrão brasileiro `dd/mm/aaaa`.
 * @param {Date|string|number|null|undefined} input
 * @returns {string}
 */
export function formatDateShortPtBr(input) {
  const date = parseSafeDate(input);
  if (!date) return 'Sem data';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Constrói a sequência ordenada de chaves `YYYY-MM` para os últimos `periodMonths` meses
 * encerrando no mês da `referenceDate`.
 * @param {number} periodMonths
 * @param {Date} referenceDate
 * @returns {string[]}
 */
function buildMonthWindow(periodMonths, referenceDate) {
  const ref = parseSafeDate(referenceDate) || new Date();
  const baseYear = ref.getFullYear();
  const baseMonth = ref.getMonth();
  const keys = [];

  for (let offset = periodMonths - 1; offset >= 0; offset -= 1) {
    const d = new Date(baseYear, baseMonth - offset, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    keys.push(`${y}-${m}`);
  }

  return keys;
}

function getItemsForList(itemsByListId, listId) {
  if (!itemsByListId || !listId) return [];
  if (itemsByListId instanceof Map) {
    const found = itemsByListId.get(listId);
    return Array.isArray(found) ? found : [];
  }
  const found = itemsByListId[listId];
  return Array.isArray(found) ? found : [];
}

function pickLatestDate(...candidates) {
  let latest = null;
  candidates.forEach((candidate) => {
    const d = parseSafeDate(candidate);
    if (d && (!latest || d.getTime() > latest.getTime())) {
      latest = d;
    }
  });
  return latest;
}

/**
 * Serviço puro de métricas e séries temporais para o Painel Principal.
 * Sem dependências de DOM — testável diretamente em Node.
 */
export class DashboardAnalyticsService {
  /**
   * Calcula KPIs gerais, série mensal (3/6/12 meses) e histórico detalhado de listas.
   * @param {{
   *   lists?: Array<Record<string, any>>,
   *   itemsByListId?: Record<string, Array<Record<string, any>>> | Map<string, Array<Record<string, any>>>,
   *   periodMonths?: number,
   *   referenceDate?: Date | string | number
   * }} [params]
   */
  static analyze({
    lists = [],
    itemsByListId = {},
    periodMonths = DEFAULT_PERIOD,
    referenceDate = new Date()
  } = {}) {
    const safeLists = Array.isArray(lists) ? lists : [];
    const safePeriod = normalizePeriod(periodMonths);
    const refDate = parseSafeDate(referenceDate) || new Date();
    const monthKeys = buildMonthWindow(safePeriod, refDate);
    const currentMonthKey = monthKeys[monthKeys.length - 1];

    const buckets = new Map();
    monthKeys.forEach((key) => {
      buckets.set(key, {
        monthKey: key,
        label: formatMonthLabel(key, { includeYear: safePeriod === 12 }),
        fullLabel: formatMonthLabel(key, { includeYear: true }),
        spentAmount: 0,
        estimatedAmount: 0,
        totalAmount: 0,
        itemCount: 0,
        basis: 'empty',
        isCurrentMonth: key === currentMonthKey
      });
    });

    let ownListsCount = 0;
    let sharedListsCount = 0;
    let totalItems = 0;
    let doneItems = 0;
    let pendingItems = 0;

    const history = safeLists.map((list) => {
      const listType = normalizeListType(list.listType || list.list_type || DEFAULT_LIST_TYPE);
      const strategy = getListStrategy(listType);
      const items = getItemsForList(itemsByListId, list.id);

      const isShared = Boolean(list.isShared);
      if (isShared) {
        sharedListsCount += 1;
      } else {
        ownListsCount += 1;
      }

      let listDoneCount = 0;
      let listTotalCount = 0;
      let inCartTotal = 0;
      let estimatedTotal = 0;
      let latestItemDate = null;

      items.forEach((item) => {
        if (!item) return;
        const qtd = Number(item.qtd);
        const price = Number(item.price);
        const safeQtd = Number.isFinite(qtd) && qtd > 0 ? qtd : 0;
        const safePrice = strategy.showPrices && Number.isFinite(price) && price >= 0 ? price : 0;
        const subtotal = safeQtd * safePrice;
        const isDone = Boolean(item.done);

        listTotalCount += 1;
        if (isDone) {
          listDoneCount += 1;
          inCartTotal += subtotal;
        }
        estimatedTotal += subtotal;

        latestItemDate = pickLatestDate(latestItemDate, item.updatedAt, item.updated_at, item.createdAt, item.created_at);
      });

      const listPendingCount = listTotalCount - listDoneCount;
      totalItems += listTotalCount;
      doneItems += listDoneCount;
      pendingItems += listPendingCount;

      inCartTotal = roundCurrency(inCartTotal);
      estimatedTotal = roundCurrency(estimatedTotal);

      // Contribuição para a série mensal:
      // - Se a lista tem itens marcados como concluídos, contabiliza `qtd * price` dos itens concluídos (realizado).
      // - Caso contrário (nenhum item marcado), contabiliza o valor estimado dos itens da lista e marca como estimado.
      const listFallbackDate = pickLatestDate(list.updatedAt, list.updated_at, list.createdAt, list.created_at, refDate);
      const listFallbackMonthKey = toMonthKey(listFallbackDate) || currentMonthKey;

      if (strategy.showPrices && listTotalCount > 0) {
        const useDoneOnly = listDoneCount > 0;

        items.forEach((item) => {
          if (!item) return;
          const isDone = Boolean(item.done);
          if (useDoneOnly && !isDone) return;

          const qtd = Number(item.qtd);
          const price = Number(item.price);
          const subtotal = (Number.isFinite(qtd) && qtd > 0 ? qtd : 0)
            * (Number.isFinite(price) && price >= 0 ? price : 0);

          if (subtotal <= 0) return;

          const itemDate = pickLatestDate(item.updatedAt, item.updated_at, item.createdAt, item.created_at) || listFallbackDate;
          const monthKey = toMonthKey(itemDate) || listFallbackMonthKey;
          const bucket = buckets.get(monthKey);
          if (!bucket) return;

          if (useDoneOnly) {
            bucket.spentAmount = roundCurrency(bucket.spentAmount + subtotal);
          } else {
            bucket.estimatedAmount = roundCurrency(bucket.estimatedAmount + subtotal);
          }
          bucket.itemCount += 1;
        });
      }

      const activityDate = pickLatestDate(list.updatedAt, list.updated_at, latestItemDate, list.createdAt, list.created_at);
      const progressPercent = listTotalCount > 0
        ? Math.round((listDoneCount / listTotalCount) * 100)
        : 0;

      const hasBudget = Number.isFinite(Number(list.budget)) && Number(list.budget) > 0;
      const budget = hasBudget ? roundCurrency(Number(list.budget)) : null;

      let displayTotal = 0;
      let displayTotalBasis = 'empty';
      if (strategy.showPrices) {
        if (listDoneCount > 0) {
          displayTotal = inCartTotal;
          displayTotalBasis = 'spent';
        } else if (estimatedTotal > 0) {
          displayTotal = estimatedTotal;
          displayTotalBasis = 'estimated';
        }
      }

      return {
        id: list.id,
        name: list.name || 'Lista sem nome',
        listType,
        typeLabel: strategy.label,
        showPrices: strategy.showPrices,
        role: list.role || 'owner',
        isShared,
        budget,
        createdAt: list.createdAt || list.created_at || null,
        updatedAt: list.updatedAt || list.updated_at || null,
        activityTimestamp: activityDate ? activityDate.getTime() : 0,
        formattedDate: formatDateShortPtBr(activityDate || list.createdAt || list.created_at),
        doneCount: listDoneCount,
        pendingCount: listPendingCount,
        totalCount: listTotalCount,
        progressPercent,
        inCartTotal,
        estimatedTotal,
        displayTotal,
        displayTotalBasis
      };
    });

    // Ordena histórico da lista mais recente para a mais antiga
    history.sort((a, b) => {
      if (b.activityTimestamp !== a.activityTimestamp) {
        return b.activityTimestamp - a.activityTimestamp;
      }
      return a.name.localeCompare(b.name, 'pt-BR');
    });

    let periodTotal = 0;
    let periodSpentTotal = 0;
    let periodEstimatedTotal = 0;
    let maxMonthTotal = 0;
    let activeMonthsCount = 0;

    const monthlySeries = monthKeys.map((key) => {
      const bucket = buckets.get(key);
      bucket.spentAmount = roundCurrency(bucket.spentAmount);
      bucket.estimatedAmount = roundCurrency(bucket.estimatedAmount);
      bucket.totalAmount = roundCurrency(bucket.spentAmount + bucket.estimatedAmount);

      if (bucket.spentAmount > 0 && bucket.estimatedAmount > 0) {
        bucket.basis = 'mixed';
      } else if (bucket.spentAmount > 0) {
        bucket.basis = 'spent';
      } else if (bucket.estimatedAmount > 0) {
        bucket.basis = 'estimated';
      } else {
        bucket.basis = 'empty';
      }

      periodTotal = roundCurrency(periodTotal + bucket.totalAmount);
      periodSpentTotal = roundCurrency(periodSpentTotal + bucket.spentAmount);
      periodEstimatedTotal = roundCurrency(periodEstimatedTotal + bucket.estimatedAmount);
      if (bucket.totalAmount > maxMonthTotal) {
        maxMonthTotal = bucket.totalAmount;
      }
      if (bucket.totalAmount > 0) {
        activeMonthsCount += 1;
      }

      return bucket;
    });

    const currentBucket = monthlySeries[monthlySeries.length - 1];
    const periodAverage = roundCurrency(periodTotal / safePeriod);
    const activeMonthsAverage = activeMonthsCount > 0
      ? roundCurrency(periodTotal / activeMonthsCount)
      : 0;

    let seriesBasis = 'empty';
    if (periodSpentTotal > 0 && periodEstimatedTotal > 0) {
      seriesBasis = 'mixed';
    } else if (periodSpentTotal > 0) {
      seriesBasis = 'spent';
    } else if (periodEstimatedTotal > 0) {
      seriesBasis = 'estimated';
    }

    return {
      summary: {
        totalLists: safeLists.length,
        ownListsCount,
        sharedListsCount,
        totalItems,
        doneItems,
        pendingItems,
        currentMonthKey,
        currentMonthLabel: currentBucket.fullLabel,
        currentMonthTotal: currentBucket.totalAmount,
        currentMonthBasis: currentBucket.basis,
        periodMonths: safePeriod,
        periodTotal,
        periodAverage,
        activeMonthsCount,
        activeMonthsAverage,
        maxMonthTotal,
        hasAnySpend: periodTotal > 0,
        seriesBasis
      },
      monthlySeries,
      history
    };
  }
}
