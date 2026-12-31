import { DEFAULT_LIST_TYPE, getListStrategy, normalizeListType } from '../models/ListStrategy.js';
import { normalizeText } from '../utils/formatters.js';

const UNIT_ALIASES = Object.freeze({
  kg: 'KG',
  kilo: 'KG',
  kilos: 'KG',
  quilo: 'KG',
  quilos: 'KG',
  g: 'Gr',
  gr: 'Gr',
  grama: 'Gr',
  gramas: 'Gr',
  ml: 'ML',
  l: 'L',
  lt: 'L',
  lts: 'L',
  litro: 'L',
  litros: 'L',
  un: 'UN',
  und: 'UN',
  unid: 'UN',
  unidade: 'UN',
  unidades: 'UN',
  cx: 'UN',
  dz: 'UN',
  pct: 'PCT',
  pcts: 'PCT',
  pacote: 'PCT',
  pacotes: 'PCT',
  fardo: 'PCT',
  saco: 'PCT',
  par: 'PAR',
  pares: 'PAR',
  kit: 'KIT',
  kits: 'KIT'
});

const UNIT_TOKEN_PATTERN = 'kg|kilos?|quilos?|gr|gramas?|g|ml|lts?|litros?|l|unid(?:ades?)?|und|un|pcts?|pacotes?|fardo|saco|pares?|par|kits?';

const SECTION_ALIASES_BY_TYPE = Object.freeze({
  market: {
    'hortifruti': 'Hortifruti',
    'frutas': 'Hortifruti',
    'verduras': 'Hortifruti',
    'legumes': 'Hortifruti',
    'acougue': 'Açougue & Frios',
    'acougue & frios': 'Açougue & Frios',
    'acougue e frios': 'Açougue & Frios',
    'carnes': 'Açougue & Frios',
    'frios': 'Açougue & Frios',
    'frios & laticinios': 'Açougue & Frios',
    'mercearia': 'Mercearia',
    'padaria': 'Mercearia',
    'acompanhamentos': 'Mercearia',
    'graos': 'Mercearia',
    'bebidas': 'Bebidas',
    'limpeza': 'Limpeza',
    'descartaveis': 'Limpeza',
    'higiene': 'Higiene',
    'higiene pessoal': 'Higiene',
    'carvao & gelo': 'Outros',
    'carvao e gelo': 'Outros',
    'outros': 'Outros'
  },
  bbq: {
    'carnes': 'Carnes',
    'acougue': 'Carnes',
    'acougue & frios': 'Carnes',
    'acompanhamentos': 'Acompanhamentos',
    'hortifruti': 'Acompanhamentos',
    'mercearia': 'Acompanhamentos',
    'padaria': 'Acompanhamentos',
    'bebidas': 'Bebidas',
    'carvao & gelo': 'Carvão & Gelo',
    'carvao e gelo': 'Carvão & Gelo',
    'carvao': 'Carvão & Gelo',
    'gelo': 'Carvão & Gelo',
    'descartaveis': 'Descartáveis',
    'limpeza': 'Descartáveis',
    'outros': 'Outros'
  },
  travel: {
    'documentos': 'Documentos',
    'roupas': 'Roupas',
    'higiene': 'Higiene',
    'eletronicos': 'Eletrônicos',
    'remedios': 'Remédios',
    'farmacia': 'Remédios',
    'outros': 'Outros'
  },
  gifts: {
    'familia': 'Família',
    'amigos': 'Amigos',
    'parceiro(a)': 'Parceiro(a)',
    'parceiro': 'Parceiro(a)',
    'criancas': 'Crianças',
    'amigo secreto': 'Amigo Secreto',
    'outros': 'Outros'
  }
});

const KEYWORD_RULES = Object.freeze([
  {
    bucket: 'charcoal',
    keywords: ['carvao', 'acendedor', 'alcool gel', 'gelo em cubo', 'saco de gelo', 'gelo']
  },
  {
    bucket: 'meat',
    keywords: [
      'picanha', 'alcatra', 'contrafile', 'contra file', 'maminha', 'fraldinha', 'costela',
      'linguica', 'toscana', 'frango', 'coxa', 'sobrecoxa', 'coracao', 'bife', 'carne',
      'bacon', 'presunto', 'peito de peru', 'queijo', 'mussarela', 'salsicha', 'peixe',
      'salmao', 'tilapia', 'file mignon', 'acem', 'patinho', 'cupim', 'panceta', 'lombo'
    ]
  },
  {
    bucket: 'drinks',
    keywords: [
      'cerveja', 'chopp', 'refrigerante', 'refri', 'coca', 'guarana', 'fanta', 'sprite',
      'agua mineral', 'agua com gas', 'agua', 'suco', 'vinho', 'energetico', 'leite',
      'achocolatado', 'vodka', 'gin', 'whisky', 'cachaca', 'cha gelado', 'mate'
    ]
  },
  {
    bucket: 'produce',
    keywords: [
      'banana', 'maca', 'tomate', 'alface', 'cebola', 'alho', 'batata', 'cenoura', 'limao',
      'laranja', 'abacate', 'uva', 'morango', 'mamao', 'melancia', 'abacaxi', 'manga',
      'cheiro verde', 'coentro', 'salsinha', 'pimentao', 'pepino', 'brocolis', 'couve',
      'rucula', 'abobrinha', 'berinjela', 'mandioca', 'verdura', 'fruta', 'legume'
    ]
  },
  {
    bucket: 'hygiene',
    keywords: [
      'shampoo', 'xampu', 'condicionador', 'sabonete', 'pasta de dente', 'creme dental',
      'escova de dente', 'papel higienico', 'desodorante', 'absorvente', 'fralda',
      'fio dental', 'enxaguante bucal', 'protetor solar', 'hidratante'
    ]
  },
  {
    bucket: 'disposables',
    keywords: [
      'copo descartavel', 'prato descartavel', 'talher descartavel', 'guardanapo',
      'papel aluminio', 'papel toalha', 'palito', 'espeto', 'filme pvc'
    ]
  },
  {
    bucket: 'cleaning',
    keywords: [
      'detergente', 'sabao em po', 'sabao liquido', 'sabao', 'amaciante', 'desinfetante',
      'agua sanitaria', 'esponja', 'saco de lixo', 'alvejante', 'limpa vidro', 'multiuso',
      'cloro', 'pano de chao', 'vassoura', 'rodo', 'lustrador'
    ]
  },
  {
    bucket: 'grocery',
    keywords: [
      'pao de alho', 'pao frances', 'pao de forma', 'pao', 'farofa', 'vinagrete', 'arroz',
      'feijao', 'macarrao', 'azeite', 'oleo', 'sal grosso', 'sal', 'acucar', 'farinha',
      'molho', 'ovos', 'ovo', 'manteiga', 'margarina', 'biscoito', 'bolacha', 'tempero',
      'maionese', 'ketchup', 'mostarda', 'cafe', 'aveia', 'granola', 'queijo coalho',
      'torrada', 'requeijao', 'iogurte', 'massa', 'extrato de tomate', 'milho', 'ervilha'
    ]
  }
]);

const BUCKET_TO_CATEGORY = Object.freeze({
  market: {
    charcoal: 'Outros',
    meat: 'Açougue & Frios',
    drinks: 'Bebidas',
    produce: 'Hortifruti',
    hygiene: 'Higiene',
    disposables: 'Limpeza',
    cleaning: 'Limpeza',
    grocery: 'Mercearia'
  },
  bbq: {
    charcoal: 'Carvão & Gelo',
    meat: 'Carnes',
    drinks: 'Bebidas',
    produce: 'Acompanhamentos',
    hygiene: 'Outros',
    disposables: 'Descartáveis',
    cleaning: 'Descartáveis',
    grocery: 'Acompanhamentos'
  },
  travel: {
    hygiene: 'Higiene'
  },
  gifts: {}
});

function parseLocalizedNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== 'string') return NaN;

  let cleaned = raw.replace(/\u00A0/g, '').replace(/\s+/g, '').trim();
  if (!cleaned) return NaN;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // Ex.: 1.250,50 -> remove milhar '.' e converte ',' para '.'
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    cleaned = cleaned.replace(',', '.');
  } else if (hasDot) {
    // Se tiver padrão explícito de milhar brasileiro (ex.: 1.000)
    const parts = cleaned.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && Number(parts[0]) >= 1)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

function normalizeUnit(rawUnit, strategy) {
  if (typeof rawUnit === 'string' && rawUnit.trim()) {
    const mapped = UNIT_ALIASES[normalizeText(rawUnit)];
    if (mapped && strategy.units.includes(mapped)) {
      return mapped;
    }
    const direct = strategy.units.find((u) => u.toLowerCase() === rawUnit.trim().toLowerCase());
    if (direct) return direct;
  }
  return strategy.units.includes('UN') ? 'UN' : strategy.defaultUnit;
}

function stripLeadingDecorations(line) {
  return line
    .replace(/\u00A0/g, ' ')
    .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\s]+/gu, '')
    .trim();
}

function isDividerLine(line) {
  const compact = line.replace(/\s+/g, '');
  if (!compact) return true;
  return /^[─—–\-=_*•·~.=+]{2,}$/u.test(compact);
}

function isIgnoredHeaderOrFooter(line) {
  const unwrapped = line
    .replace(/\u00A0/g, ' ')
    .trim()
    .replace(/^\*+|\*+$/g, '')
    .trim();
  const stripped = stripLeadingDecorations(unwrapped)
    .replace(/^\*+|\*+$/g, '')
    .trim();
  const norm = normalizeText(stripped);

  if (!norm) return true;
  if (/^mercado\s+checklist(\b|\s|$)/i.test(norm)) return true;
  if (/^no\s+carrinho\b/i.test(norm)) return true;
  if (/^restante\b/i.test(norm)) return true;
  if (/^total\s*(geral|estimado|churrasco|presentes)?\s*[:(]/i.test(norm)) return true;
  if (/^orcamento\s*[:(]/i.test(norm)) return true;
  if (/^rateio\s*[:(]/i.test(norm)) return true;
  return false;
}

function hasStatusOrBulletPrefix(line) {
  return /^(\s*(?:✅|☑️|✔|✓|⬜|☐|◻|▢|\[[ xX]?\]|\([xX]\)|[-•–—]\s+|\d+[.)]\s+))/u.test(line);
}

function looksLikeStructuredItem(line) {
  return /\(\s*\d+(?:[.,]\d+)?\s*[a-zA-Z]*\s*[×xX*]\s*(?:R\$\s*)?[\d.,]+\s*\)/u.test(line);
}

/**
 * Tenta extrair um título de seção (ex.: `*CARNES*`, `Bebidas:`, `CARVÃO & GELO`).
 * @param {string} rawLine
 * @returns {string | null}
 */
function extractSectionHeader(rawLine) {
  const trimmed = rawLine.trim();
  if (!trimmed || hasStatusOrBulletPrefix(trimmed) || looksLikeStructuredItem(trimmed)) {
    return null;
  }

  // Formato negrito WhatsApp: *CARNES*, *CARVÃO & GELO*
  const boldMatch = trimmed.match(/^\*([^*]{2,40})\*$/);
  if (boldMatch) {
    const candidate = stripLeadingDecorations(boldMatch[1]).replace(/:+$/, '').trim();
    if (candidate && !/\d/.test(candidate)) {
      return candidate;
    }
  }

  // Formato terminado em ':' (ex.: "Carnes:", "Bebidas:")
  if (trimmed.endsWith(':') && trimmed.length <= 42) {
    const candidate = stripLeadingDecorations(trimmed.slice(0, -1)).replace(/^\*+|\*+$/g, '').trim();
    if (candidate && !/\d/.test(candidate) && candidate.split(/\s+/).length <= 4) {
      return candidate;
    }
  }

  // Linha curta inteira em CAIXA ALTA (ex.: "BEBIDAS", "CARVÃO & GELO")
  const plain = stripLeadingDecorations(trimmed);
  if (
    plain.length >= 3
    && plain.length <= 32
    && !/\d/.test(plain)
    && !/R\$/i.test(plain)
    && plain === plain.toUpperCase()
    && /[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]/u.test(plain)
    && plain.split(/\s+/).length <= 4
  ) {
    return plain;
  }

  return null;
}

function mapSectionToCategory(sectionTitle, strategy) {
  if (!sectionTitle) return null;
  const norm = normalizeText(sectionTitle);
  if (!norm) return null;

  // Correspondência direta com categorias da estratégia ativa
  const direct = strategy.categories.find((cat) => normalizeText(cat) === norm);
  if (direct) return direct;

  // Correspondência por tabela de aliases da estratégia
  const aliasMap = SECTION_ALIASES_BY_TYPE[strategy.type] || {};
  if (aliasMap[norm]) {
    return aliasMap[norm];
  }

  // Correspondência parcial segura (ex.: "Carnes Bovinas" -> "Carnes")
  for (const [aliasKey, targetCat] of Object.entries(aliasMap)) {
    if (norm.includes(aliasKey) || aliasKey.includes(norm)) {
      return targetCat;
    }
  }

  return null;
}

function classifyByKeywords(description, strategy) {
  const norm = normalizeText(description);
  if (!norm) return strategy.defaultCategory;

  const padded = ` ${norm} `;
  const bucketMap = BUCKET_TO_CATEGORY[strategy.type] || {};

  for (const rule of KEYWORD_RULES) {
    const matched = rule.keywords.some((kw) => {
      if (kw.includes(' ')) {
        return norm.includes(kw);
      }
      // Evita falso positivo em substrings muito curtas (ex.: "sal" dentro de "salsicha")
      if (kw.length <= 3) {
        return new RegExp(`(^|[^a-z0-9])${kw}(s)?($|[^a-z0-9])`).test(norm);
      }
      return padded.includes(` ${kw}`) || norm.includes(kw);
    });

    if (matched && bucketMap[rule.bucket] && strategy.categories.includes(bucketMap[rule.bucket])) {
      return bucketMap[rule.bucket];
    }
  }

  return strategy.defaultCategory;
}

function detectSuggestedListType(sectionsDetected, parsedDrafts) {
  const normSections = sectionsDetected.map((s) => normalizeText(s));
  const hasCarnes = normSections.some((s) => s === 'carnes' || s.includes('churrasco'));
  const hasCarvaoOrGelo = normSections.some((s) => s.includes('carvao') || s.includes('gelo'));
  const hasAcompanhamentos = normSections.some((s) => s.includes('acompanhamento'));
  const hasDescartaveis = normSections.some((s) => s.includes('descartave'));

  const bbqSectionSignals = [hasCarnes, hasCarvaoOrGelo, hasAcompanhamentos, hasDescartaveis]
    .filter(Boolean).length;

  if (bbqSectionSignals >= 2 || (hasCarnes && (hasCarvaoOrGelo || hasAcompanhamentos))) {
    return 'bbq';
  }

  // Sem seções explícitas: só sugere 'bbq' se maioria clara dos itens for de churrasco
  if (normSections.length === 0 && parsedDrafts.length >= 3) {
    let bbqHits = 0;
    let everydayGroceryHits = 0;
    const bbqWords = ['picanha', 'alcatra', 'maminha', 'fraldinha', 'costela', 'linguica', 'carvao', 'pao de alho', 'sal grosso', 'gelo'];
    const groceryWords = ['leite', 'ovos', 'ovo', 'arroz', 'feijao', 'detergente', 'sabao', 'shampoo', 'papel higienico'];

    parsedDrafts.forEach((d) => {
      const n = normalizeText(d.desc);
      if (bbqWords.some((w) => n.includes(w))) bbqHits += 1;
      if (groceryWords.some((w) => n.includes(w))) everydayGroceryHits += 1;
    });

    if (bbqHits >= 3 && everydayGroceryHits === 0) {
      return 'bbq';
    }
  }

  return DEFAULT_LIST_TYPE;
}

/**
 * Extrai status, descrição, quantidade, unidade e preço unitário de uma linha de item.
 * @param {string} rawLine
 */
function parseRawItemLine(rawLine) {
  let working = rawLine.replace(/\u00A0/g, ' ').trim();
  if (!working) return null;

  let done = false;

  // 1. Extrai checkbox / marcador de status
  if (/^(?:✅|☑️|✔|✓|\[[xX]\]|\([xX]\))/u.test(working)) {
    done = true;
    working = working.replace(/^(?:✅|☑️|✔|✓|\[[xX]\]|\([xX]\))\s*/u, '').trim();
  } else if (/^(?:⬜|☐|◻|▢|\[\s*\]|\(\s*\))/u.test(working)) {
    done = false;
    working = working.replace(/^(?:⬜|☐|◻|▢|\[\s*\]|\(\s*\))\s*/u, '').trim();
  } else if (/^(?:[-•–—*]\s+|\d+[.)]\s+)/u.test(working)) {
    working = working.replace(/^(?:[-•–—*]\s+|\d+[.)]\s+)/u, '').trim();
  }

  if (!working) return null;

  // 2. Formato estruturado WhatsApp: "Linguiça Toscana (1KG × R$ 0,00) = *R$ 0,00*"
  const structuredRegex = /\(\s*(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)?\s*[×xX*]\s*(?:R\$\s*)?([\d.,]+)\s*\)(?:\s*=\s*\*?(?:R\$\s*)?[\d.,]+\*?)?\s*$/u;
  const structuredMatch = working.match(structuredRegex);

  if (structuredMatch) {
    const desc = working.slice(0, structuredMatch.index).trim().replace(/^[-–—:]+|[-–—:]+$/g, '').trim();
    const qtd = parseLocalizedNumber(structuredMatch[1]);
    const rawUnit = structuredMatch[2] || '';
    const price = parseLocalizedNumber(structuredMatch[3]);

    if (!desc) return null;

    return {
      desc,
      qtd: Number.isFinite(qtd) && qtd > 0 ? qtd : 1,
      rawUnit,
      price: Number.isFinite(price) && price >= 0 ? price : 0,
      done
    };
  }

  // 3. Formato livre (escrito à mão):
  // Extrai preço opcional (ex.: "R$ 8,50", "R$ 49,90")
  let price = 0;
  const priceMatch = working.match(/(?:^|\s)[-=]?\s*R\$\s*([\d.,]+)\b/i);
  if (priceMatch) {
    const parsedPrice = parseLocalizedNumber(priceMatch[1]);
    if (Number.isFinite(parsedPrice) && parsedPrice >= 0) {
      price = parsedPrice;
    }
    working = `${working.slice(0, priceMatch.index)} ${working.slice(priceMatch.index + priceMatch[0].length)}`.trim();
    working = working.replace(/\s*[-–—=]\s*$/, '').trim();
  }

  let qtd = 1;
  let rawUnit = '';
  let desc = working;

  const startQtyUnitRegex = new RegExp(
    `^(\\d+(?:[.,]\\d+)?)\\s*(${UNIT_TOKEN_PATTERN})\\b(?:\\s+de\\b)?\\s+(.+)$`,
    'i'
  );
  const endQtyUnitRegex = new RegExp(
    `^(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s*(${UNIT_TOKEN_PATTERN})$`,
    'i'
  );
  const startBareQtyRegex = /^(\d+(?:[.,]\d+)?)\s*(?:x\s+)?([a-zA-ZÀ-ÿ].+)$/i;

  const startUnitMatch = working.match(startQtyUnitRegex);
  if (startUnitMatch) {
    const parsedQtd = parseLocalizedNumber(startUnitMatch[1]);
    if (Number.isFinite(parsedQtd) && parsedQtd > 0) {
      qtd = parsedQtd;
      rawUnit = startUnitMatch[2];
      desc = startUnitMatch[3].trim();
    }
  } else {
    const endUnitMatch = working.match(endQtyUnitRegex);
    if (endUnitMatch) {
      const parsedQtd = parseLocalizedNumber(endUnitMatch[2]);
      if (Number.isFinite(parsedQtd) && parsedQtd > 0) {
        desc = endUnitMatch[1].trim();
        qtd = parsedQtd;
        rawUnit = endUnitMatch[3];
      }
    } else {
      const bareQtyMatch = working.match(startBareQtyRegex);
      if (bareQtyMatch) {
        const parsedQtd = parseLocalizedNumber(bareQtyMatch[1]);
        if (Number.isFinite(parsedQtd) && parsedQtd > 0) {
          qtd = parsedQtd;
          desc = bareQtyMatch[2].trim();
        }
      }
    }
  }

  desc = desc.replace(/^\*+|\*+$/g, '').replace(/\s+/g, ' ').trim();
  if (!desc) return null;

  return {
    desc,
    qtd,
    rawUnit,
    price,
    done
  };
}

/**
 * Serviço puro (sem DOM) para importar listas de compras a partir de texto estruturado
 * (exportação WhatsApp) ou texto livre escrito à mão.
 */
export class ListTextParserService {
  /**
   * Converte texto colado em itens estruturados e metadados sugeridos.
   * @param {string} rawText
   * @param {{ listType?: string }} [options]
   * @returns {{
   *   suggestedName: string,
   *   suggestedListType: 'market' | 'bbq' | 'travel' | 'gifts',
   *   items: Array<{ desc: string, qtd: number, unit: string, price: number, category: string, done: boolean }>,
   *   ignoredLines: string[],
   *   sectionsDetected: string[]
   * }}
   */
  static parse(rawText, options = {}) {
    if (typeof rawText !== 'string' || !rawText.trim()) {
      const fallbackType = options.listType ? normalizeListType(options.listType) : DEFAULT_LIST_TYPE;
      return {
        suggestedName: fallbackType === 'bbq' ? 'Churrasco Importado' : 'Lista Importada',
        suggestedListType: fallbackType,
        items: [],
        ignoredLines: [],
        sectionsDetected: []
      };
    }

    const rawLines = rawText.split(/\r?\n/);
    const ignoredLines = [];
    const sectionsDetected = [];
    const drafts = [];
    let currentSection = null;

    rawLines.forEach((rawLine) => {
      const trimmed = rawLine.replace(/\u00A0/g, ' ').trim();
      if (!trimmed) return;

      if (isDividerLine(trimmed) || isIgnoredHeaderOrFooter(trimmed)) {
        ignoredLines.push(trimmed);
        return;
      }

      const sectionTitle = extractSectionHeader(trimmed);
      if (sectionTitle) {
        currentSection = sectionTitle;
        if (!sectionsDetected.includes(sectionTitle)) {
          sectionsDetected.push(sectionTitle);
        }
        return;
      }

      const parsedItem = parseRawItemLine(trimmed);
      if (!parsedItem) {
        ignoredLines.push(trimmed);
        return;
      }

      drafts.push({
        ...parsedItem,
        sectionTitle: currentSection
      });
    });

    const detectedType = detectSuggestedListType(sectionsDetected, drafts);
    const resolvedType = options.listType ? normalizeListType(options.listType) : detectedType;
    const strategy = getListStrategy(resolvedType);

    const items = drafts.map((draft) => {
      const unit = normalizeUnit(draft.rawUnit, strategy);
      const fromSection = draft.sectionTitle
        ? mapSectionToCategory(draft.sectionTitle, strategy)
        : null;
      const category = fromSection || classifyByKeywords(draft.desc, strategy);

      return {
        desc: draft.desc,
        qtd: draft.qtd,
        unit,
        price: strategy.showPrices ? draft.price : 0,
        category,
        done: Boolean(draft.done)
      };
    });

    const suggestedName = resolvedType === 'bbq'
      ? 'Churrasco Importado'
      : 'Lista Importada';

    return {
      suggestedName,
      suggestedListType: detectedType,
      items,
      ignoredLines,
      sectionsDetected
    };
  }
}
