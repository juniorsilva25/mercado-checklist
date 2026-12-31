import {
  DEFAULT_PERIOD,
  DashboardAnalyticsService,
  SUPPORTED_PERIODS,
  normalizePeriod
} from '../services/DashboardAnalyticsService.js';
import { ROLE_LABELS } from '../models/ListPermissions.js';
import { formatCurrency, normalizeText } from '../utils/formatters.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgIcon(paths, { size = 18, strokeWidth = 1.8 } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  paths.forEach((d) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  });

  return svg;
}

const DASH_ICONS = Object.freeze({
  menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  plus: ['M12 5v14', 'M5 12h14'],
  moon: ['M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'],
  sun: ['M12 2v2', 'M12 20v2', 'M4.93 4.93l1.41 1.41', 'M17.66 17.66l1.41 1.41', 'M2 12h2', 'M20 12h2', 'M6.34 17.66l-1.41 1.41', 'M19.07 4.93l-1.41 1.41', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  chart: ['M18 20V10', 'M12 20V4', 'M6 20v-6'],
  open: ['M5 12h14', 'M13 5l7 7-7 7'],
  duplicate: ['M8 8h12v12H8z', 'M4 16H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v1'],
  importText: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M12 18v-6', 'M9 15l3-3 3 3'],
  lists: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01']
});

/**
 * Formata valores compactos para rótulos de barras do gráfico SVG.
 * @param {number} value
 * @param {boolean} compact
 * @returns {string}
 */
function formatBarValue(value, compact = false) {
  if (!Number.isFinite(value) || value <= 0) return '';
  if (compact && value >= 1000) {
    const k = value / 1000;
    const formatted = k >= 10 ? Math.round(k) : Number(k.toFixed(1));
    return `R$ ${String(formatted).replace('.', ',')}k`;
  }
  if (compact) {
    return `R$ ${Math.round(value)}`;
  }
  return formatCurrency(value);
}

/**
 * Controlador visual do Painel Principal (`#dashboard-view`).
 * 100% construído via DOM API e SVG nativo (`createElementNS`), sem innerHTML ou emojis.
 */
export class DashboardUI {
  /**
   * @param {{
   *   mountEl: HTMLElement,
   *   onOpenDrawer: () => void,
   *   onToggleTheme: () => void,
   *   onNewList: () => void,
   *   onOpenList: (listId: string) => void | Promise<void>,
   *   onDuplicateList: (listId: string, listName: string) => void | Promise<void>
   * }} options
   */
  constructor(options) {
    this._mountEl = options.mountEl;
    this._onOpenDrawer = options.onOpenDrawer;
    this._onToggleTheme = options.onToggleTheme;
    this._onNewList = options.onNewList;
    this._onImportText = options.onImportText || (() => {});
    this._onOpenList = options.onOpenList;
    this._onDuplicateList = options.onDuplicateList;

    this._periodMonths = DEFAULT_PERIOD;
    this._searchQuery = '';
    this._typeFilter = 'all';
    this._theme = 'light';
    this._user = null;
    this._rawData = { lists: [], itemsByListId: {} };
    this._analysis = null;
    this._duplicatingListId = null;

    this._els = {};
    this._buildDom();
  }

  /**
   * Retorna o botão de menu do cabeçalho do painel para sincronização de aria-expanded.
   * @returns {HTMLButtonElement}
   */
  get drawerTriggerBtn() {
    return this._els.drawerBtn;
  }

  _buildDom() {
    this._mountEl.replaceChildren();

    // 1. Cabeçalho do Painel
    const header = document.createElement('header');
    header.className = 'dashboard-header';

    const headerLeft = document.createElement('div');
    headerLeft.className = 'header-left';

    const drawerBtn = document.createElement('button');
    drawerBtn.type = 'button';
    drawerBtn.id = 'btn-dashboard-drawer-open';
    drawerBtn.className = 'btn-hamburger';
    drawerBtn.setAttribute('aria-label', 'Abrir menu lateral');
    drawerBtn.setAttribute('title', 'Abrir menu lateral');
    drawerBtn.setAttribute('aria-controls', 'drawer-panel');
    drawerBtn.setAttribute('aria-expanded', 'false');
    drawerBtn.appendChild(createSvgIcon(DASH_ICONS.menu, { size: 20, strokeWidth: 1.8 }));
    drawerBtn.addEventListener('click', () => this._onOpenDrawer());

    const titleWrap = document.createElement('div');
    titleWrap.className = 'header-title-wrap';

    const title = document.createElement('h1');
    title.className = 'app-title';
    title.textContent = 'Painel Principal';

    const subtitle = document.createElement('p');
    subtitle.className = 'app-subtitle';
    subtitle.textContent = 'Visão geral das suas listas e gastos mensais';

    titleWrap.append(title, subtitle);
    headerLeft.append(drawerBtn, titleWrap);

    const headerActions = document.createElement('div');
    headerActions.className = 'dashboard-header-actions';

    const importBtn = document.createElement('button');
    importBtn.type = 'button';
    importBtn.id = 'btn-dashboard-import-text';
    importBtn.className = 'btn-secondary btn-with-icon dashboard-import-btn';
    importBtn.append(
      createSvgIcon(DASH_ICONS.importText, { size: 16, strokeWidth: 1.8 }),
      document.createTextNode('Importar texto')
    );
    importBtn.addEventListener('click', () => this._onImportText());

    const newListBtn = document.createElement('button');
    newListBtn.type = 'button';
    newListBtn.id = 'btn-dashboard-new-list';
    newListBtn.className = 'btn-primary btn-with-icon dashboard-new-btn';
    newListBtn.append(
      createSvgIcon(DASH_ICONS.plus, { size: 17, strokeWidth: 2 }),
      document.createTextNode('Nova Lista')
    );
    newListBtn.addEventListener('click', () => this._onNewList());

    const themeBtn = document.createElement('button');
    themeBtn.type = 'button';
    themeBtn.id = 'btn-dashboard-theme-toggle';
    themeBtn.className = 'btn-theme';
    themeBtn.setAttribute('aria-label', 'Alternar tema claro/escuro');
    themeBtn.setAttribute('title', 'Alternar tema claro/escuro');

    const themeIconSlot = document.createElement('span');
    themeIconSlot.className = 'btn-svg-slot';
    themeIconSlot.setAttribute('aria-hidden', 'true');
    themeIconSlot.appendChild(createSvgIcon(DASH_ICONS.moon, { size: 18, strokeWidth: 1.8 }));
    themeBtn.appendChild(themeIconSlot);
    themeBtn.addEventListener('click', () => this._onToggleTheme());

    headerActions.append(importBtn, newListBtn, themeBtn);
    header.append(headerLeft, headerActions);

    // 2. Cards de Resumo (KPIs)
    const kpiSection = document.createElement('section');
    kpiSection.className = 'dashboard-kpi-grid';
    kpiSection.setAttribute('aria-label', 'Resumo geral');

    const kpiLists = this._createKpiCard('Listas criadas', '0', '0 próprias • 0 compartilhadas');
    const kpiCurrentMonth = this._createKpiCard('Gasto no mês atual', 'R$ 0,00', 'Sem gastos registrados', true);
    const kpiPeriodAvg = this._createKpiCard('Média do período', 'R$ 0,00', 'Últimos 6 meses');

    kpiSection.append(kpiLists.card, kpiCurrentMonth.card, kpiPeriodAvg.card);

    // 3. Infográfico de Gastos Mensais
    const chartCard = document.createElement('section');
    chartCard.className = 'card dashboard-chart-card';
    chartCard.setAttribute('aria-label', 'Infográfico de gastos mensais');

    const chartHeader = document.createElement('div');
    chartHeader.className = 'dashboard-section-header';

    const chartTitleWrap = document.createElement('div');
    const chartTitle = document.createElement('h2');
    chartTitle.className = 'dashboard-section-title';
    chartTitle.textContent = 'Gastos Mensais';

    const chartBasisText = document.createElement('p');
    chartBasisText.className = 'dashboard-section-subtitle';
    chartBasisText.textContent = 'Acompanhe sua evolução mensal por período.';
    chartTitleWrap.append(chartTitle, chartBasisText);

    const periodGroup = document.createElement('div');
    periodGroup.className = 'period-segmented';
    periodGroup.setAttribute('role', 'group');
    periodGroup.setAttribute('aria-label', 'Selecionar período do gráfico');

    const periodButtons = {};
    SUPPORTED_PERIODS.forEach((months) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = months === this._periodMonths ? 'period-btn active' : 'period-btn';
      btn.dataset.period = String(months);
      btn.setAttribute('aria-pressed', String(months === this._periodMonths));
      btn.textContent = `${months} meses`;
      btn.addEventListener('click', () => this.setPeriod(months));
      periodButtons[months] = btn;
      periodGroup.appendChild(btn);
    });

    chartHeader.append(chartTitleWrap, periodGroup);

    const chartContainer = document.createElement('div');
    chartContainer.className = 'dashboard-chart-container';

    const chartLegend = document.createElement('div');
    chartLegend.className = 'dashboard-chart-legend';
    chartLegend.hidden = true;

    chartCard.append(chartHeader, chartContainer, chartLegend);

    // 4. Histórico de Listas Recentes
    const historyCard = document.createElement('section');
    historyCard.className = 'card dashboard-history-card';
    historyCard.setAttribute('aria-label', 'Histórico de listas recentes');

    const historyHeader = document.createElement('div');
    historyHeader.className = 'dashboard-section-header';

    const historyTitleRow = document.createElement('div');
    historyTitleRow.className = 'dashboard-history-title-row';

    const historyTitle = document.createElement('h2');
    historyTitle.className = 'dashboard-section-title';
    historyTitle.textContent = 'Histórico de Listas';

    const historyCountBadge = document.createElement('span');
    historyCountBadge.className = 'dashboard-count-pill';
    historyCountBadge.textContent = '0';

    historyTitleRow.append(historyTitle, historyCountBadge);
    historyHeader.appendChild(historyTitleRow);

    const filterRow = document.createElement('div');
    filterRow.className = 'dashboard-history-filters';

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.id = 'dashboard-history-search';
    searchInput.placeholder = 'Filtrar listas por nome...';
    searchInput.setAttribute('aria-label', 'Filtrar listas por nome');
    searchInput.addEventListener('input', () => {
      this._searchQuery = searchInput.value;
      this._renderHistory();
    });

    const typeFilterSelect = document.createElement('select');
    typeFilterSelect.id = 'dashboard-history-filter';
    typeFilterSelect.setAttribute('aria-label', 'Filtrar listas por tipo');
    const filterOptions = [
      { value: 'all', label: 'Todos os tipos' },
      { value: 'market', label: 'Mercado' },
      { value: 'bbq', label: 'Churrasco' },
      { value: 'travel', label: 'Viagem' },
      { value: 'gifts', label: 'Presentes' },
      { value: 'shared', label: 'Compartilhadas' }
    ];
    filterOptions.forEach(({ value, label }) => {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      typeFilterSelect.appendChild(opt);
    });
    typeFilterSelect.addEventListener('change', () => {
      this._typeFilter = typeFilterSelect.value;
      this._renderHistory();
    });

    filterRow.append(searchInput, typeFilterSelect);

    const historyList = document.createElement('ul');
    historyList.id = 'dashboard-history-list';
    historyList.className = 'history-list';
    historyList.setAttribute('aria-label', 'Listas recentes');

    historyCard.append(historyHeader, filterRow, historyList);

    this._mountEl.append(header, kpiSection, chartCard, historyCard);

    this._els = {
      drawerBtn,
      subtitle,
      themeBtn,
      themeIconSlot,
      kpiLists,
      kpiCurrentMonth,
      kpiPeriodAvg,
      chartBasisText,
      periodButtons,
      chartContainer,
      chartLegend,
      historyCountBadge,
      searchInput,
      typeFilterSelect,
      historyList
    };
  }

  _createKpiCard(labelText, initialValue, initialSub, isAccent = false) {
    const card = document.createElement('article');
    card.className = isAccent ? 'dashboard-kpi-card is-accent' : 'dashboard-kpi-card';

    const label = document.createElement('span');
    label.className = 'dashboard-kpi-label';
    label.textContent = labelText;

    const value = document.createElement('strong');
    value.className = 'dashboard-kpi-value price-value';
    value.textContent = initialValue;

    const sub = document.createElement('span');
    sub.className = 'dashboard-kpi-sub';
    sub.textContent = initialSub;

    card.append(label, value, sub);
    return { card, label, value, sub };
  }

  /**
   * Atualiza o ícone do tema no cabeçalho do painel.
   * @param {'light' | 'dark'} theme
   */
  setTheme(theme) {
    this._theme = theme === 'dark' ? 'dark' : 'light';
    const isDark = this._theme === 'dark';
    this._els.themeIconSlot.replaceChildren(
      createSvgIcon(isDark ? DASH_ICONS.sun : DASH_ICONS.moon, { size: 18, strokeWidth: 1.8 })
    );
    this._els.themeBtn.setAttribute(
      'aria-label',
      isDark
        ? 'Alternar tema claro/escuro (ativar modo claro)'
        : 'Alternar tema claro/escuro (ativar modo escuro)'
    );
  }

  /**
   * Altera o período ativo (3, 6 ou 12 meses) e re-renderiza métricas e gráfico.
   * @param {number} periodMonths
   */
  setPeriod(periodMonths) {
    this._periodMonths = normalizePeriod(periodMonths);
    Object.entries(this._els.periodButtons).forEach(([key, btn]) => {
      const isActive = Number(key) === this._periodMonths;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
    this._recomputeAndRender();
  }

  /**
   * Atualiza dados consolidados e re-renderiza o Painel Principal.
   * @param {{
   *   lists: Array<object>,
   *   itemsByListId: Record<string, Array<object>>,
   *   user?: { fullName?: string, email?: string } | null
   * }} payload
   */
  update({ lists = [], itemsByListId = {}, user = null }) {
    this._rawData = { lists, itemsByListId };
    this._user = user;

    if (user && user.fullName) {
      const firstName = user.fullName.trim().split(/\s+/)[0];
      this._els.subtitle.textContent = `Olá, ${firstName} • acompanhe suas listas e gastos`;
    } else {
      this._els.subtitle.textContent = 'Visão geral das suas listas e gastos mensais';
    }

    this._recomputeAndRender();
  }

  _recomputeAndRender() {
    this._analysis = DashboardAnalyticsService.analyze({
      lists: this._rawData.lists,
      itemsByListId: this._rawData.itemsByListId,
      periodMonths: this._periodMonths
    });

    this._renderKpis();
    this._renderChart();
    this._renderHistory();
  }

  _renderKpis() {
    const { summary } = this._analysis;

    this._els.kpiLists.value.textContent = String(summary.totalLists);
    const sharedText = summary.sharedListsCount === 1 ? 'compartilhada' : 'compartilhadas';
    const ownText = summary.ownListsCount === 1 ? 'própria' : 'próprias';
    this._els.kpiLists.sub.textContent = `${summary.ownListsCount} ${ownText} • ${summary.sharedListsCount} ${sharedText}`;

    this._els.kpiCurrentMonth.value.textContent = formatCurrency(summary.currentMonthTotal);
    const basisHint = summary.currentMonthBasis === 'estimated'
      ? 'estimado'
      : summary.currentMonthBasis === 'mixed'
        ? 'concluídos + estimado'
        : summary.currentMonthBasis === 'spent'
          ? 'concluídos'
          : 'sem gastos';
    this._els.kpiCurrentMonth.sub.textContent = `${summary.currentMonthLabel} • ${basisHint}`;

    this._els.kpiPeriodAvg.value.textContent = formatCurrency(summary.periodAverage);
    this._els.kpiPeriodAvg.sub.textContent = `${summary.doneItems}/${summary.totalItems} itens concluídos (${summary.periodMonths}m)`;
  }

  _renderChart() {
    const { summary, monthlySeries } = this._analysis;
    const container = this._els.chartContainer;
    container.replaceChildren();

    if (summary.seriesBasis === 'spent') {
      this._els.chartBasisText.textContent = 'Baseado nos itens marcados como concluídos (no carrinho).';
    } else if (summary.seriesBasis === 'estimated') {
      this._els.chartBasisText.textContent = 'Valor estimado — listas sem itens marcados como concluídos.';
    } else if (summary.seriesBasis === 'mixed') {
      this._els.chartBasisText.textContent = 'Itens concluídos + valor estimado para listas sem itens marcados.';
    } else {
      this._els.chartBasisText.textContent = 'Registre preços nas suas listas para acompanhar os gastos mensais.';
    }

    if (!summary.hasAnySpend) {
      this._els.chartLegend.hidden = true;
      const empty = document.createElement('div');
      empty.className = 'chart-empty-state';

      const iconWrap = document.createElement('div');
      iconWrap.className = 'empty-icon';
      iconWrap.appendChild(createSvgIcon(DASH_ICONS.chart, { size: 22, strokeWidth: 1.7 }));

      const title = document.createElement('p');
      title.className = 'empty-title';
      title.textContent = 'Nenhum gasto registrado neste período';

      const hint = document.createElement('p');
      hint.className = 'empty-hint';
      hint.textContent = 'Adicione itens com preço e marque-os no carrinho para visualizar a evolução mensal aqui.';

      empty.append(iconWrap, title, hint);
      container.appendChild(empty);
      return;
    }

    // Gráfico de colunas nativo em SVG (100% createElementNS)
    const width = 600;
    const height = 224;
    const padLeft = 16;
    const padRight = 16;
    const padTop = 34;
    const baselineY = 186;
    const plotHeight = baselineY - padTop;
    const plotWidth = width - padLeft - padRight;
    const count = monthlySeries.length;
    const slotWidth = plotWidth / count;
    const maxBarWidth = count <= 3 ? 52 : count <= 6 ? 40 : 24;
    const barWidth = Math.min(maxBarWidth, Math.max(14, Math.floor(slotWidth * 0.56)));
    const compactLabels = count >= 6;
    const maxValue = summary.maxMonthTotal > 0 ? summary.maxMonthTotal : 1;

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('class', 'dashboard-chart-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute(
      'aria-label',
      `Gráfico de gastos mensais dos últimos ${summary.periodMonths} meses. Total no período: ${formatCurrency(summary.periodTotal)}.`
    );

    // Linhas de grade horizontais sutis
    [0, 0.5, 1].forEach((ratio) => {
      const y = baselineY - Math.round(plotHeight * ratio);
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', String(padLeft));
      line.setAttribute('x2', String(width - padRight));
      line.setAttribute('y1', String(y));
      line.setAttribute('y2', String(y));
      line.setAttribute('class', ratio === 0 ? 'chart-baseline' : 'chart-grid-line');
      svg.appendChild(line);
    });

    monthlySeries.forEach((entry, index) => {
      const group = document.createElementNS(SVG_NS, 'g');
      const centerX = padLeft + (slotWidth * index) + (slotWidth / 2);
      const barX = Math.round(centerX - (barWidth / 2));

      const titleEl = document.createElementNS(SVG_NS, 'title');
      const basisTag = entry.basis === 'estimated'
        ? ' (estimado)'
        : entry.basis === 'mixed'
          ? ' (concluídos + estimado)'
          : entry.basis === 'spent'
            ? ' (concluídos)'
            : '';
      titleEl.textContent = `${entry.fullLabel}: ${formatCurrency(entry.totalAmount)}${basisTag}`;
      group.appendChild(titleEl);

      if (entry.totalAmount > 0) {
        const rawHeight = Math.round((entry.totalAmount / maxValue) * plotHeight);
        const barHeight = Math.max(8, rawHeight);
        const barY = baselineY - barHeight;

        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', String(barX));
        rect.setAttribute('y', String(barY));
        rect.setAttribute('width', String(barWidth));
        rect.setAttribute('height', String(barHeight));
        rect.setAttribute('rx', '6');
        rect.setAttribute('ry', '6');

        const classes = ['chart-bar'];
        if (entry.isCurrentMonth) classes.push('is-current');
        if (entry.basis === 'estimated') classes.push('is-estimated');
        rect.setAttribute('class', classes.join(' '));
        group.appendChild(rect);

        const valueText = document.createElementNS(SVG_NS, 'text');
        valueText.setAttribute('x', String(Math.round(centerX)));
        valueText.setAttribute('y', String(Math.max(14, barY - 8)));
        valueText.setAttribute('text-anchor', 'middle');
        valueText.setAttribute(
          'class',
          entry.isCurrentMonth ? 'chart-value-label is-current' : 'chart-value-label'
        );
        valueText.textContent = formatBarValue(entry.totalAmount, compactLabels);
        group.appendChild(valueText);
      } else {
        const stub = document.createElementNS(SVG_NS, 'rect');
        stub.setAttribute('x', String(barX));
        stub.setAttribute('y', String(baselineY - 3));
        stub.setAttribute('width', String(barWidth));
        stub.setAttribute('height', '3');
        stub.setAttribute('rx', '1.5');
        stub.setAttribute('class', 'chart-bar is-empty');
        group.appendChild(stub);
      }

      const monthText = document.createElementNS(SVG_NS, 'text');
      monthText.setAttribute('x', String(Math.round(centerX)));
      monthText.setAttribute('y', String(baselineY + 20));
      monthText.setAttribute('text-anchor', 'middle');
      monthText.setAttribute(
        'class',
        entry.isCurrentMonth ? 'chart-month-label is-current' : 'chart-month-label'
      );
      monthText.textContent = count === 12 ? entry.label.split('/')[0] : entry.label;
      group.appendChild(monthText);

      svg.appendChild(group);
    });

    container.appendChild(svg);

    // Legenda limpa abaixo do gráfico
    const legend = this._els.chartLegend;
    legend.replaceChildren();
    legend.append(
      this._createLegendItem('Mês atual', 'is-current'),
      this._createLegendItem('Meses anteriores', 'is-past')
    );
    if (summary.seriesBasis === 'estimated' || summary.seriesBasis === 'mixed') {
      legend.appendChild(this._createLegendItem('Estimado (sem itens concluídos)', 'is-estimated'));
    }
    legend.hidden = false;
  }

  _createLegendItem(text, toneClass) {
    const item = document.createElement('span');
    item.className = 'chart-legend-item';

    const dot = document.createElement('span');
    dot.className = `chart-legend-dot ${toneClass}`;
    dot.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.textContent = text;

    item.append(dot, label);
    return item;
  }

  _getFilteredHistory() {
    const all = this._analysis ? this._analysis.history : [];
    const query = normalizeText(this._searchQuery);

    return all.filter((entry) => {
      if (this._typeFilter === 'shared' && !entry.isShared) return false;
      if (this._typeFilter !== 'all' && this._typeFilter !== 'shared' && entry.listType !== this._typeFilter) {
        return false;
      }
      if (query) {
        const hay = normalizeText(`${entry.name} ${entry.typeLabel}`);
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }

  _renderHistory() {
    const listEl = this._els.historyList;
    listEl.replaceChildren();

    const filtered = this._getFilteredHistory();
    const totalCount = this._analysis ? this._analysis.history.length : 0;
    this._els.historyCountBadge.textContent = String(filtered.length);

    if (filtered.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'empty-state';

      const iconWrap = document.createElement('div');
      iconWrap.className = 'empty-icon';
      iconWrap.appendChild(createSvgIcon(DASH_ICONS.lists, { size: 22, strokeWidth: 1.7 }));

      const title = document.createElement('p');
      title.className = 'empty-title';
      title.textContent = totalCount === 0
        ? 'Nenhuma lista criada ainda'
        : 'Nenhuma lista corresponde ao filtro';

      const hint = document.createElement('p');
      hint.className = 'empty-hint';
      hint.textContent = totalCount === 0
        ? 'Crie sua primeira lista para começar a organizar suas compras.'
        : 'Limpe a busca ou selecione outro tipo de lista para ver todo o histórico.';

      emptyLi.append(iconWrap, title, hint);

      if (totalCount === 0) {
        const createBtn = document.createElement('button');
        createBtn.type = 'button';
        createBtn.className = 'btn-primary btn-sm btn-with-icon';
        createBtn.append(
          createSvgIcon(DASH_ICONS.plus, { size: 15, strokeWidth: 2 }),
          document.createTextNode('Criar primeira lista')
        );
        createBtn.addEventListener('click', () => this._onNewList());
        emptyLi.appendChild(createBtn);
      }

      listEl.appendChild(emptyLi);
      return;
    }

    const fragment = document.createDocumentFragment();
    filtered.forEach((entry) => {
      fragment.appendChild(this._createHistoryCard(entry));
    });
    listEl.appendChild(fragment);
  }

  _createHistoryCard(entry) {
    const li = document.createElement('li');
    li.className = 'history-card';

    // Linha superior: título, tipo, papel RBAC e data
    const topRow = document.createElement('div');
    topRow.className = 'history-card-top';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'history-title-group';

    const nameEl = document.createElement('strong');
    nameEl.className = 'history-name';
    nameEl.textContent = entry.name;

    const badges = document.createElement('div');
    badges.className = 'history-badges';

    const typePill = document.createElement('span');
    typePill.className = 'list-type-pill';
    typePill.textContent = entry.typeLabel;

    const roleBadge = document.createElement('span');
    roleBadge.className = `role-badge role-${entry.role}`;
    roleBadge.textContent = ROLE_LABELS[entry.role] || entry.role;

    badges.append(typePill, roleBadge);
    titleGroup.append(nameEl, badges);

    const dateEl = document.createElement('span');
    dateEl.className = 'history-date';
    dateEl.textContent = entry.formattedDate;

    topRow.append(titleGroup, dateEl);

    // Linha de métricas: progresso + valores
    const metricsRow = document.createElement('div');
    metricsRow.className = 'history-metrics';

    const progressWrap = document.createElement('div');
    progressWrap.className = 'history-progress-wrap';

    const progressLabel = document.createElement('span');
    progressLabel.className = 'history-progress-text';
    progressLabel.textContent = entry.totalCount === 0
      ? 'Nenhum item adicionado'
      : `${entry.doneCount} de ${entry.totalCount} ${entry.totalCount === 1 ? 'item concluído' : 'itens concluídos'}`;

    const progressBar = document.createElement('progress');
    progressBar.className = 'history-progress-bar';
    progressBar.max = 100;
    progressBar.value = entry.progressPercent;
    progressBar.setAttribute('aria-label', `Progresso de ${entry.name}: ${entry.progressPercent}%`);

    progressWrap.append(progressLabel, progressBar);

    const financeWrap = document.createElement('div');
    financeWrap.className = 'history-finance';

    if (entry.showPrices) {
      const amountEl = document.createElement('strong');
      amountEl.className = 'history-amount price-value';
      const amountPrefix = entry.displayTotalBasis === 'spent'
        ? 'Gasto: '
        : entry.displayTotalBasis === 'estimated'
          ? 'Estimado: '
          : 'Total: ';
      amountEl.textContent = `${amountPrefix}${formatCurrency(entry.displayTotal)}`;
      financeWrap.appendChild(amountEl);

      if (entry.budget) {
        const budgetEl = document.createElement('span');
        budgetEl.className = 'history-budget price-value';
        budgetEl.textContent = `Orçamento: ${formatCurrency(entry.budget)}`;
        financeWrap.appendChild(budgetEl);
      } else if (entry.displayTotalBasis === 'spent' && entry.estimatedTotal > entry.inCartTotal) {
        const estEl = document.createElement('span');
        estEl.className = 'history-budget price-value';
        estEl.textContent = `Estimado: ${formatCurrency(entry.estimatedTotal)}`;
        financeWrap.appendChild(estEl);
      }
    } else {
      const pctEl = document.createElement('strong');
      pctEl.className = 'history-amount price-value';
      pctEl.textContent = `${entry.progressPercent}% pronto`;
      financeWrap.appendChild(pctEl);
    }

    metricsRow.append(progressWrap, financeWrap);

    // Ações: Abrir e Duplicar
    const actionsRow = document.createElement('div');
    actionsRow.className = 'history-actions';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn-primary btn-sm btn-with-icon history-btn-open';
    openBtn.append(
      createSvgIcon(DASH_ICONS.open, { size: 15, strokeWidth: 2 }),
      document.createTextNode('Abrir')
    );
    openBtn.setAttribute('aria-label', `Abrir lista ${entry.name}`);
    openBtn.addEventListener('click', () => this._onOpenList(entry.id));

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'btn-secondary btn-sm btn-with-icon history-btn-duplicate';
    const isDuplicatingThis = this._duplicatingListId === entry.id;
    dupBtn.disabled = Boolean(this._duplicatingListId);
    dupBtn.append(
      createSvgIcon(DASH_ICONS.duplicate, { size: 15, strokeWidth: 1.8 }),
      document.createTextNode(isDuplicatingThis ? 'Duplicando...' : 'Duplicar')
    );
    dupBtn.setAttribute('aria-label', `Duplicar lista ${entry.name}`);
    dupBtn.addEventListener('click', async () => {
      if (this._duplicatingListId) return;
      this._duplicatingListId = entry.id;
      this._renderHistory();
      try {
        await this._onDuplicateList(entry.id, entry.name);
      } finally {
        this._duplicatingListId = null;
        this._renderHistory();
      }
    });

    actionsRow.append(openBtn, dupBtn);

    li.append(topRow, metricsRow, actionsRow);
    return li;
  }
}
