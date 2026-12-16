import { ExportAdapter } from './ExportAdapter.js';
import { formatCurrency, formatQuantity } from '../utils/formatters.js';

/**
 * Adapter responsável por formatar a ShoppingList e compartilhá-la via WhatsApp,
 * com fallback seguro para a área de transferência.
 */
export class WhatsAppAdapter extends ExportAdapter {
  /**
   * Monta o texto estruturado por categoria com subtotais e resumo financeiro.
   * @param {import('../models/ShoppingList.js').ShoppingList} shoppingList
   * @returns {string}
   */
  buildText(shoppingList) {
    const grouped = shoppingList.getGroupedByCategory();
    const totals = shoppingList.getTotals();

    const lines = ['*🛒 MERCADO CHECKLIST*', ''];

    grouped.forEach((items, category) => {
      lines.push(`*${category.toUpperCase()}*`);
      items.forEach((item) => {
        const icon = item.done ? '✅' : '⬜';
        const qty = `${formatQuantity(item.qtd)}${item.unit}`;
        const unitPrice = formatCurrency(item.price);
        const subtotal = formatCurrency(item.subtotal);
        lines.push(`${icon} ${item.desc} (${qty} × ${unitPrice}) = *${subtotal}*`);
      });
      lines.push('');
    });

    lines.push('────────────────────');
    lines.push(`🛍️ No carrinho (${totals.doneCount}): *${formatCurrency(totals.inCartTotal)}*`);
    lines.push(`📝 Restante (${totals.pendingCount}): *${formatCurrency(totals.remainingTotal)}*`);
    lines.push(`💰 *TOTAL GERAL: ${formatCurrency(totals.grandTotal)}*`);

    if (totals.budget) {
      lines.push(`🎯 Orçamento: ${formatCurrency(totals.budget)}`);
    }

    return lines.join('\n');
  }

  /**
   * Gera a URL oficial de compartilhamento do WhatsApp.
   * @param {string} text
   * @returns {string}
   */
  buildUrl(text) {
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  /**
   * Fallback copiando o texto para a área de transferência.
   * @param {string} text
   * @returns {Promise<{ ok: boolean, method: string, message: string }>}
   */
  async _copyFallback(text) {
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== 'function'
      ) {
        throw new Error('Clipboard API indisponível neste navegador.');
      }

      await navigator.clipboard.writeText(text);
      return {
        ok: true,
        method: 'clipboard',
        message: 'Lista copiada para a área de transferência.'
      };
    } catch (error) {
      console.error('Falha ao copiar lista para a área de transferência:', error);
      throw new Error('Não foi possível abrir o WhatsApp nem copiar a lista automaticamente.');
    }
  }

  /**
   * @param {import('../models/ShoppingList.js').ShoppingList} shoppingList
   */
  async export(shoppingList) {
    this.assertNotEmpty(shoppingList);

    const text = this.buildText(shoppingList);
    const url = this.buildUrl(text);

    try {
      const popup = typeof window !== 'undefined'
        ? window.open(url, '_blank', 'noopener,noreferrer')
        : null;

      if (!popup) {
        return await this._copyFallback(text);
      }

      return {
        ok: true,
        method: 'whatsapp',
        message: 'WhatsApp aberto com a sua lista.'
      };
    } catch (error) {
      console.error('Erro ao abrir WhatsApp, acionando fallback:', error);
      return await this._copyFallback(text);
    }
  }
}
