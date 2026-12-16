/**
 * Utilitários puros de formatação para o padrão brasileiro (pt-BR).
 */

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL'
});

const quantityFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3
});

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short'
});

/**
 * Formata um valor numérico como moeda BRL.
 * @param {number} value
 * @returns {string}
 */
export function formatCurrency(value) {
  const safeValue = Number.isFinite(value) ? value : 0;
  return currencyFormatter.format(safeValue);
}

/**
 * Formata quantidades com até 3 casas decimais sem zeros à direita desnecessários.
 * @param {number} value
 * @returns {string}
 */
export function formatQuantity(value) {
  const safeValue = Number.isFinite(value) ? value : 0;
  return quantityFormatter.format(safeValue);
}

/**
 * Formata uma data no padrão local pt-BR.
 * @param {Date|string|number} [date]
 * @returns {string}
 */
export function formatDateTime(date = new Date()) {
  const instance = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(instance.getTime())) {
    return dateTimeFormatter.format(new Date());
  }
  return dateTimeFormatter.format(instance);
}

/**
 * Normaliza texto para buscas sem diferenciar maiúsculas ou acentos.
 * @param {string} value
 * @returns {string}
 */
export function normalizeText(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}
