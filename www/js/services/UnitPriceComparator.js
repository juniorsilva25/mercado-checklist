/**
 * Serviço determinístico de comparação de embalagens por preço unitário base
 * (converte KG/Gr para preço por 1 Kg e L/ML para preço por 1 Litro).
 */

const UNIT_CONVERSIONS = Object.freeze({
  KG: { dimension: 'mass', factorToBase: 1, baseLabel: 'kg' },
  GR: { dimension: 'mass', factorToBase: 0.001, baseLabel: 'kg' },
  G: { dimension: 'mass', factorToBase: 0.001, baseLabel: 'kg' },
  L: { dimension: 'volume', factorToBase: 1, baseLabel: 'L' },
  ML: { dimension: 'volume', factorToBase: 0.001, baseLabel: 'L' },
  UN: { dimension: 'count', factorToBase: 1, baseLabel: 'un' }
});

function roundTo(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export class UnitPriceComparator {
  /**
   * Normaliza uma unidade de medida para lookup na tabela de conversões.
   * @param {string} unit
   */
  static resolveUnit(unit) {
    const key = typeof unit === 'string' ? unit.trim().toUpperCase() : '';
    const spec = UNIT_CONVERSIONS[key];
    if (!spec) {
      throw new Error(`Unidade não suportada para comparação: "${unit}". Use KG, Gr, L, ML ou UN.`);
    }
    return { key, ...spec };
  }

  /**
   * Compara 2 ou mais embalagens da mesma dimensão física (massa, volume ou unidade)
   * e retorna a opção mais econômica e o percentual de economia.
   * @param {Array<{ label?: string, price: number, quantity: number, unit: string }>} options
   */
  static compare(options) {
    if (!Array.isArray(options) || options.length < 2) {
      throw new Error('Informe pelo menos 2 embalagens para comparar.');
    }

    let expectedDimension = null;
    let baseUnitLabel = '';

    const evaluated = options.map((entry, index) => {
      if (!entry || typeof entry !== 'object') {
        throw new Error(`Opção ${index + 1} inválida.`);
      }

      const price = Number(entry.price);
      const quantity = Number(entry.quantity);

      if (!Number.isFinite(price) || price <= 0) {
        throw new Error(`Informe um preço maior que zero para a opção ${index + 1}.`);
      }

      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new Error(`Informe uma quantidade maior que zero para a opção ${index + 1}.`);
      }

      const unitInfo = UnitPriceComparator.resolveUnit(entry.unit);
      if (expectedDimension === null) {
        expectedDimension = unitInfo.dimension;
        baseUnitLabel = unitInfo.baseLabel;
      } else if (unitInfo.dimension !== expectedDimension) {
        throw new Error('Compare embalagens da mesma medida (ex.: KG com Gr, ou L com ML).');
      }

      const baseQuantity = quantity * unitInfo.factorToBase;
      const unitPrice = price / baseQuantity;

      return {
        index,
        label: typeof entry.label === 'string' && entry.label.trim()
          ? entry.label.trim()
          : `Opção ${index + 1}`,
        price,
        quantity,
        unit: entry.unit,
        baseQuantity: roundTo(baseQuantity, 4),
        unitPrice: roundTo(unitPrice, 2),
        rawUnitPrice: unitPrice
      };
    });

    const sorted = [...evaluated].sort((a, b) => a.rawUnitPrice - b.rawUnitPrice);
    const bestOption = sorted[0];
    const worstOption = sorted[sorted.length - 1];

    const savingsPerBaseUnit = roundTo(worstOption.rawUnitPrice - bestOption.rawUnitPrice, 2);
    const savingsPercent = worstOption.rawUnitPrice > 0
      ? roundTo(((worstOption.rawUnitPrice - bestOption.rawUnitPrice) / worstOption.rawUnitPrice) * 100, 1)
      : 0;

    return {
      dimension: expectedDimension,
      baseUnitLabel,
      results: sorted.map(({ rawUnitPrice: _ignored, ...item }, rank) => ({
        ...item,
        rank: rank + 1,
        isBest: rank === 0
      })),
      bestOption: {
        label: bestOption.label,
        unitPrice: bestOption.unitPrice,
        baseUnitLabel
      },
      worstOption: {
        label: worstOption.label,
        unitPrice: worstOption.unitPrice,
        baseUnitLabel
      },
      savingsPerBaseUnit,
      savingsPercent
    };
  }
}
