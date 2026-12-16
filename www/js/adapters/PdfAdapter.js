import { ExportAdapter } from './ExportAdapter.js';
import { formatCurrency, formatDateTime, formatQuantity } from '../utils/formatters.js';

/**
 * Adapter responsável por gerar o relatório em PDF A4 paginado via jsPDF.
 */
export class PdfAdapter extends ExportAdapter {
  /**
   * @param {{ getJsPDF?: () => unknown, fileName?: string }} [options]
   */
  constructor(options = {}) {
    super();
    this._getJsPDF = options.getJsPDF || (() => (
      typeof window !== 'undefined' && window.jspdf ? window.jspdf.jsPDF : null
    ));
    this._fileName = options.fileName || 'lista-mercado.pdf';
  }

  /**
   * Constrói o documento jsPDF (método separado facilita testes unitários).
   * @param {import('../models/ShoppingList.js').ShoppingList} shoppingList
   */
  createDocument(shoppingList) {
    this.assertNotEmpty(shoppingList);

    const JsPDFConstructor = this._getJsPDF();
    if (typeof JsPDFConstructor !== 'function') {
      throw new Error('Biblioteca jsPDF não carregada. Verifique www/vendor/jspdf.umd.min.js.');
    }

    const doc = new JsPDFConstructor({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 14;
    const marginTop = 18;
    const marginBottom = 20;
    const contentWidth = pageWidth - marginX * 2;
    const lineHeight = 5.5;

    const colStatusX = marginX;
    const colItemX = marginX + 12;
    const colQtdX = marginX + 106;
    const colUnitPriceX = marginX + 132;
    const colSubtotalX = pageWidth - marginX;
    const itemColMaxWidth = colQtdX - colItemX - 4;

    let y = marginTop;

    const drawTableHeader = () => {
      doc.setFillColor(240, 244, 250);
      doc.rect(marginX, y - 4.5, contentWidth, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(40, 50, 70);

      doc.text('OK', colStatusX + 1, y);
      doc.text('Item', colItemX, y);
      doc.text('Qtd', colQtdX, y);
      doc.text('Unit.', colUnitPriceX, y);
      doc.text('Subtotal', colSubtotalX, y, { align: 'right' });

      y += 7;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(33, 37, 41);
    };

    const ensureSpace = (requiredHeight, repeatHeader = false) => {
      if (y + requiredHeight <= pageHeight - marginBottom) return;
      doc.addPage();
      y = marginTop;
      if (repeatHeader) {
        drawTableHeader();
      }
    };

    // Cabeçalho principal
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(15, 98, 254);
    doc.text('Mercado Checklist', marginX, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 110, 125);
    doc.text(`Gerado em ${formatDateTime(new Date())}`, pageWidth - marginX, y, { align: 'right' });

    y += 5;
    doc.setDrawColor(215, 222, 232);
    doc.setLineWidth(0.4);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 9;

    drawTableHeader();

    const grouped = shoppingList.getGroupedByCategory();

    grouped.forEach((items, category) => {
      ensureSpace(14, true);

      // Subtítulo da categoria
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 98, 254);
      doc.text(category, marginX, y);
      y += 5.5;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(33, 37, 41);

      items.forEach((item) => {
        const wrappedDesc = doc.splitTextToSize(item.desc, itemColMaxWidth);
        const rowHeight = Math.max(wrappedDesc.length * lineHeight, 6.5) + 1.5;

        ensureSpace(rowHeight, true);

        const statusMark = item.done ? '[X]' : '[ ]';
        const qtyLabel = `${formatQuantity(item.qtd)} ${item.unit}`;

        doc.text(statusMark, colStatusX + 1, y);
        doc.text(wrappedDesc, colItemX, y);
        doc.text(qtyLabel, colQtdX, y);
        doc.text(formatCurrency(item.price), colUnitPriceX, y);
        doc.text(formatCurrency(item.subtotal), colSubtotalX, y, { align: 'right' });

        y += rowHeight;
        doc.setDrawColor(238, 241, 245);
        doc.setLineWidth(0.2);
        doc.line(marginX, y - 2.5, pageWidth - marginX, y - 2.5);
      });

      y += 3;
    });

    // Bloco de resumo financeiro
    const totals = shoppingList.getTotals();
    const summaryHeight = totals.budget ? 34 : 28;
    ensureSpace(summaryHeight + 4, false);

    y += 3;
    doc.setFillColor(246, 248, 252);
    doc.setDrawColor(210, 220, 235);
    doc.roundedRect(marginX, y, contentWidth, summaryHeight, 2, 2, 'FD');

    let summaryY = y + 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(55, 65, 81);

    doc.text(`No carrinho (${totals.doneCount} itens):`, marginX + 5, summaryY);
    doc.text(formatCurrency(totals.inCartTotal), pageWidth - marginX - 5, summaryY, { align: 'right' });

    summaryY += 6.5;
    doc.text(`Restante (${totals.pendingCount} itens):`, marginX + 5, summaryY);
    doc.text(formatCurrency(totals.remainingTotal), pageWidth - marginX - 5, summaryY, { align: 'right' });

    if (totals.budget) {
      summaryY += 6.5;
      doc.text('Orçamento máximo:', marginX + 5, summaryY);
      doc.text(formatCurrency(totals.budget), pageWidth - marginX - 5, summaryY, { align: 'right' });
    }

    summaryY += 7.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 98, 254);
    doc.text('TOTAL GERAL:', marginX + 5, summaryY);
    doc.text(formatCurrency(totals.grandTotal), pageWidth - marginX - 5, summaryY, { align: 'right' });

    // Numeração de páginas no rodapé
    const totalPages = doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page += 1) {
      doc.setPage(page);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(130, 140, 155);
      doc.text(
        `Mercado Checklist • Página ${page} de ${totalPages}`,
        pageWidth / 2,
        pageHeight - 9,
        { align: 'center' }
      );
    }

    return doc;
  }

  /**
   * Gera e faz o download do PDF.
   * @param {import('../models/ShoppingList.js').ShoppingList} shoppingList
   */
  async export(shoppingList) {
    try {
      const doc = this.createDocument(shoppingList);
      const totalPages = doc.getNumberOfPages();
      doc.save(this._fileName);

      return {
        ok: true,
        method: 'pdf',
        pages: totalPages,
        message: `PDF gerado com sucesso (${totalPages} ${totalPages === 1 ? 'página' : 'páginas'}).`
      };
    } catch (error) {
      console.error('Erro ao gerar PDF:', error);
      throw error instanceof Error
        ? error
        : new Error('Não foi possível gerar o arquivo PDF.');
    }
  }
}
