/**
 * Serviço determinístico de cálculo de churrasco (carnes, acompanhamentos,
 * bebidas, carvão/gelo e rateio por pagante).
 */

function roundOneDecimal(value) {
  return Math.max(0.1, Math.round(value * 10) / 10);
}

function roundCurrency(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export class BbqCalculator {
  /**
   * Calcula quantidades recomendadas e gera itens prontos para uma lista `bbq`.
   * @param {{ adults: number, children?: number, drinkers?: number, durationHours?: number }} params
   */
  static calculate({ adults, children = 0, drinkers = 0, durationHours = 4 }) {
    const numAdults = Math.floor(Number(adults));
    const numChildren = Math.floor(Number(children ?? 0));
    const numDrinkers = Math.floor(Number(drinkers ?? 0));
    const numHours = Number(durationHours ?? 4);

    if (!Number.isFinite(numAdults) || numAdults < 1) {
      throw new Error('Informe pelo menos 1 adulto para calcular o churrasco.');
    }
    if (!Number.isFinite(numChildren) || numChildren < 0) {
      throw new Error('O número de crianças não pode ser negativo.');
    }
    if (!Number.isFinite(numDrinkers) || numDrinkers < 0) {
      throw new Error('O número de pessoas que bebem cerveja não pode ser negativo.');
    }
    if (numDrinkers > numAdults) {
      throw new Error('O número de bebedores não pode ser maior que o de adultos.');
    }
    if (!Number.isFinite(numHours) || numHours < 1 || numHours > 12) {
      throw new Error('Informe uma duração entre 1 e 12 horas.');
    }

    const durationFactor = numHours / 4;
    const totalPeople = numAdults + numChildren;
    const nonDrinkingAdults = numAdults - numDrinkers;

    // Carnes: 400g por adulto + 200g por criança ajustados pela duração
    const totalMeatKg = roundOneDecimal(((numAdults * 0.4) + (numChildren * 0.2)) * durationFactor);
    const beefKg = roundOneDecimal(totalMeatKg * 0.6);
    const sausageKg = roundOneDecimal(totalMeatKg * 0.25);
    const chickenKg = roundOneDecimal(totalMeatKg * 0.15);

    // Acompanhamentos
    const garlicBreadPacks = Math.max(1, Math.ceil(totalPeople / 3));
    const farofaUnits = Math.max(1, Math.ceil(totalPeople / 6));
    const vinaigretteKits = Math.max(1, Math.ceil(totalPeople / 6));

    // Bebidas
    const beerLiters = numDrinkers > 0
      ? Math.max(1, Math.ceil(numDrinkers * 1.5 * durationFactor))
      : 0;
    const sodaLiters = Math.max(
      2,
      Math.ceil(((nonDrinkingAdults * 0.8) + (numDrinkers * 0.3) + (numChildren * 0.5)) * durationFactor)
    );
    const waterLiters = Math.max(2, Math.ceil(totalPeople * 0.5 * durationFactor));

    // Carvão, gelo e descartáveis
    const charcoalKg = Math.max(3, Math.ceil(totalMeatKg * 1.1));
    const icePacks = Math.max(1, Math.ceil(totalPeople / 4));
    const disposablesPacks = Math.max(1, Math.ceil(totalPeople / 10));

    const items = [
      { desc: 'Carne bovina (Picanha/Alcatra/Contrafilé)', qtd: beefKg, unit: 'KG', price: 0, category: 'Carnes' },
      { desc: 'Linguiça toscana', qtd: sausageKg, unit: 'KG', price: 0, category: 'Carnes' },
      { desc: 'Asa ou coração de frango', qtd: chickenKg, unit: 'KG', price: 0, category: 'Carnes' },
      { desc: 'Pão de alho', qtd: garlicBreadPacks, unit: 'PCT', price: 0, category: 'Acompanhamentos' },
      { desc: 'Farofa pronta', qtd: farofaUnits, unit: 'UN', price: 0, category: 'Acompanhamentos' },
      { desc: 'Kit vinagrete / salada', qtd: vinaigretteKits, unit: 'UN', price: 0, category: 'Acompanhamentos' },
      { desc: 'Refrigerante / Suco', qtd: sodaLiters, unit: 'L', price: 0, category: 'Bebidas' },
      { desc: 'Água mineral', qtd: waterLiters, unit: 'L', price: 0, category: 'Bebidas' },
      { desc: 'Carvão vegetal', qtd: charcoalKg, unit: 'KG', price: 0, category: 'Carvão & Gelo' },
      { desc: 'Gelo em cubos (saco 5kg)', qtd: icePacks, unit: 'PCT', price: 0, category: 'Carvão & Gelo' },
      { desc: 'Pratos, copos e guardanapos', qtd: disposablesPacks, unit: 'PCT', price: 0, category: 'Descartáveis' }
    ];

    if (beerLiters > 0) {
      items.splice(6, 0, {
        desc: 'Cerveja',
        qtd: beerLiters,
        unit: 'L',
        price: 0,
        category: 'Bebidas'
      });
    }

    return {
      summary: {
        adults: numAdults,
        children: numChildren,
        drinkers: numDrinkers,
        totalPeople,
        payers: numAdults,
        totalMeatKg: roundOneDecimal(beefKg + sausageKg + chickenKg),
        beerLiters,
        sodaLiters,
        charcoalKg
      },
      items
    };
  }

  /**
   * Calcula o rateio exato do valor total pelo número de pagantes.
   * @param {number} totalAmount
   * @param {number} payers
   */
  static calculateSplit(totalAmount, payers) {
    const amount = Number(totalAmount);
    const numPayers = Math.floor(Number(payers));

    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error('O valor total para rateio não pode ser negativo.');
    }
    if (!Number.isFinite(numPayers) || numPayers < 1) {
      throw new Error('Informe pelo menos 1 pagante para calcular o rateio.');
    }

    return {
      totalAmount: roundCurrency(amount),
      payers: numPayers,
      perPerson: roundCurrency(amount / numPayers)
    };
  }
}
