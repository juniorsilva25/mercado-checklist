import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIST_TYPES,
  getListStrategy,
  getAllListStrategies,
  normalizeListType
} from '../www/js/models/ListStrategy.js';
import { ShoppingItem } from '../www/js/models/ShoppingItem.js';
import { ShoppingList } from '../www/js/models/ShoppingList.js';
import { UnitPriceComparator } from '../www/js/services/UnitPriceComparator.js';
import { BbqCalculator } from '../www/js/services/BbqCalculator.js';
import { WakeLockService } from '../www/js/services/WakeLockService.js';
import { LocalStorageRepository } from '../www/js/repositories/StorageRepository.js';

function createMockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
}

describe('ListStrategy (4 modos polimórficos)', () => {
  it('expõe os 4 tipos suportados e normaliza desconhecidos para market', () => {
    assert.deepEqual(LIST_TYPES, ['market', 'bbq', 'travel', 'gifts']);
    assert.equal(getAllListStrategies().length, 4);
    assert.equal(normalizeListType('bbq'), 'bbq');
    assert.equal(normalizeListType('invalido'), 'market');
    assert.equal(normalizeListType(null), 'market');
  });

  it('calcula resumos específicos para market, bbq (com rateio), travel (% da mala) e gifts', () => {
    // 1. Mercado
    const marketList = new ShoppingList([], 200, { listType: 'market' });
    marketList.addItem({ desc: 'Arroz', qtd: 2, unit: 'KG', price: 10, category: 'Mercearia', done: true });
    marketList.addItem({ desc: 'Feijão', qtd: 1, unit: 'KG', price: 8, category: 'Mercearia', done: false });
    const marketSummary = marketList.getSummary();
    assert.equal(marketSummary.mode, 'market');
    assert.equal(marketSummary.showPrices, true);
    assert.equal(marketSummary.showBudget, true);
    assert.equal(marketSummary.cards[0].label, 'No Carrinho');
    assert.equal(marketSummary.grandTotal, 28);

    // 2. Churrasco (com rateio por pagante)
    const bbqList = new ShoppingList([], null, { listType: 'bbq', metadata: { bbq: { payers: 4 } } });
    bbqList.addItem({ desc: 'Picanha', qtd: 2, unit: 'KG', price: 80, category: 'Carnes', done: true });
    bbqList.addItem({ desc: 'Carvão', qtd: 1, unit: 'PCT', price: 40, category: 'Carvão & Gelo', done: false });
    const bbqSummary = bbqList.getSummary();
    assert.equal(bbqSummary.mode, 'bbq');
    assert.equal(bbqSummary.payers, 4);
    assert.equal(bbqSummary.perPerson, 50);
    assert.equal(bbqSummary.cards[2].label, 'Rateio (4p)');

    // 3. Viagem (% da mala pronta, sem preços/orçamento)
    const travelList = new ShoppingList([], null, { listType: 'travel' });
    travelList.addItem({ desc: 'Passaporte', qtd: 1, unit: 'UN', category: 'Documentos', done: true });
    travelList.addItem({ desc: 'Tênis', qtd: 1, unit: 'PAR', category: 'Roupas', done: false });
    const travelSummary = travelList.getSummary();
    assert.equal(travelSummary.mode, 'travel');
    assert.equal(travelSummary.showPrices, false);
    assert.equal(travelSummary.showBudget, false);
    assert.equal(travelSummary.progressPercent, 50);
    assert.equal(travelSummary.cards[2].value, '50%');

    // 4. Presentes
    const giftsList = new ShoppingList([], 500, { listType: 'gifts' });
    giftsList.addItem({ desc: 'Livro', qtd: 1, unit: 'UN', price: 75, category: 'Família', done: true });
    giftsList.addItem({ desc: 'Perfume', qtd: 1, unit: 'KIT', price: 225, category: 'Parceiro(a)', done: false });
    const giftsSummary = giftsList.getSummary();
    assert.equal(giftsSummary.mode, 'gifts');
    assert.equal(giftsSummary.inCartTotal, 75);
    assert.equal(giftsSummary.grandTotal, 300);
    assert.equal(giftsSummary.cards[0].label, 'Comprados');
    assert.equal(getListStrategy('gifts').categories.includes('Amigo Secreto'), true);
  });
});

describe('ShoppingItem — Histórico de Preços (metadata.priceHistory)', () => {
  it('registra histórico ao concluir item com preço > 0 e limita aos últimos 5 registros', () => {
    const item = new ShoppingItem({ desc: 'Café', qtd: 1, unit: 'UN', price: 15, category: 'Mercearia' });
    assert.equal(item.priceHistory.length, 0);

    // Simula 6 ciclos de compra com preços diferentes
    const prices = [15, 16, 17, 18, 19, 20];
    prices.forEach((p) => {
      item.update({ price: p, done: false });
      item.toggle(); // marca como concluído -> registra no histórico
    });

    assert.equal(item.priceHistory.length, 5);
    assert.deepEqual(item.priceHistory.map((e) => e.price), [16, 17, 18, 19, 20]);
    assert.equal(item.lastPriceRecord.price, 20);
    assert.ok(Array.isArray(item.toJSON().metadata.priceHistory));
  });

  it('não registra histórico quando preço é zero ou quando está sendo desmarcado', () => {
    const freeItem = new ShoppingItem({ desc: 'Item sem preço', qtd: 1, price: 0 });
    freeItem.toggle();
    assert.equal(freeItem.priceHistory.length, 0);

    const paidItem = new ShoppingItem({ desc: 'Leite', qtd: 1, price: 6, done: true });
    paidItem.toggle(); // desmarcar não deve registrar
    assert.equal(paidItem.priceHistory.length, 0);
  });
});

describe('UnitPriceComparator', () => {
  it('compara embalagens em Gr vs KG e calcula economia corretamente', () => {
    const res = UnitPriceComparator.compare([
      { label: 'Pacote 500g', price: 12, quantity: 500, unit: 'Gr' }, // R$ 24/kg
      { label: 'Pacote 1kg', price: 18, quantity: 1, unit: 'KG' }     // R$ 18/kg
    ]);

    assert.equal(res.dimension, 'mass');
    assert.equal(res.baseUnitLabel, 'kg');
    assert.equal(res.bestOption.label, 'Pacote 1kg');
    assert.equal(res.bestOption.unitPrice, 18);
    assert.equal(res.savingsPerBaseUnit, 6);
    assert.equal(res.savingsPercent, 25);
    assert.equal(res.results[0].isBest, true);
  });

  it('compara embalagens em ML vs L e bloqueia mistura de dimensões incompatíveis', () => {
    const res = UnitPriceComparator.compare([
      { label: 'Lata 350ml', price: 3.5, quantity: 350, unit: 'ML' }, // R$ 10/L
      { label: 'Garrafa 2L', price: 12, quantity: 2, unit: 'L' }      // R$ 6/L
    ]);

    assert.equal(res.dimension, 'volume');
    assert.equal(res.baseUnitLabel, 'L');
    assert.equal(res.bestOption.label, 'Garrafa 2L');
    assert.equal(res.savingsPercent, 40);

    assert.throws(() => {
      UnitPriceComparator.compare([
        { price: 10, quantity: 1, unit: 'KG' },
        { price: 10, quantity: 1, unit: 'L' }
      ]);
    }, /mesma medida/i);
  });
});

describe('BbqCalculator', () => {
  it('calcula quantidades recomendadas de carnes, bebidas, carvão e gera itens válidos', () => {
    const plan = BbqCalculator.calculate({ adults: 10, children: 4, drinkers: 6, durationHours: 4 });
    assert.equal(plan.summary.totalPeople, 14);
    assert.equal(plan.summary.payers, 10);
    assert.ok(plan.summary.totalMeatKg >= 4.5);
    assert.ok(plan.summary.beerLiters >= 9);
    assert.ok(plan.items.length >= 11);

    // Todos os itens gerados devem ser válidos numa ShoppingList do tipo 'bbq'
    const bbqList = new ShoppingList([], null, { listType: 'bbq' });
    plan.items.forEach((item) => bbqList.addItem(item));
    assert.equal(bbqList.items.length, plan.items.length);
  });

  it('calcula rateio por pagante e valida entradas inválidas', () => {
    const split = BbqCalculator.calculateSplit(350, 7);
    assert.equal(split.perPerson, 50);
    assert.equal(split.payers, 7);

    assert.throws(() => BbqCalculator.calculate({ adults: 0 }), /pelo menos 1 adulto/i);
    assert.throws(() => BbqCalculator.calculate({ adults: 2, drinkers: 5 }), /maior que o de adultos/i);
    assert.throws(() => BbqCalculator.calculateSplit(100, 0), /pelo menos 1 pagante/i);
  });
});

describe('WakeLockService (fallback seguro)', () => {
  it('opera silenciosamente sem lançar erro quando navigator.wakeLock não existe', async () => {
    const service = new WakeLockService({ nav: {}, doc: null });
    assert.equal(service.isSupported, false);
    assert.equal(await service.enable(), false);
    assert.equal(service.isActive, false);
    assert.equal(await service.disable(), true);
  });
});

describe('LocalStorageRepository — Persistência de listType e metadata', () => {
  it('persiste e recupera listType, metadata da lista e metadata dos itens', async () => {
    const storage = createMockStorage();
    const repo = new LocalStorageRepository({ storage });

    const bbq = await repo.createList({
      name: 'Churrasco da Firma',
      listType: 'bbq',
      budget: 600,
      metadata: { bbq: { adults: 8, payers: 8 } }
    });
    assert.equal(bbq.listType, 'bbq');
    assert.equal(bbq.metadata.bbq.payers, 8);

    const picanha = new ShoppingItem(
      { desc: 'Picanha', qtd: 2, unit: 'KG', price: 85, category: 'Carnes' },
      'bbq'
    );
    picanha.toggle(); // registra priceHistory em metadata
    await repo.addListItem(bbq.id, picanha);

    // Nova instância do repositório lendo do mesmo storage (simula reload da página)
    const reloadedRepo = new LocalStorageRepository({ storage });
    const reloadedLists = await reloadedRepo.getLists();
    const reloadedBbq = reloadedLists.find((l) => l.id === bbq.id);
    assert.equal(reloadedBbq.listType, 'bbq');
    assert.equal(reloadedBbq.metadata.bbq.payers, 8);

    const { items } = await reloadedRepo.loadListItems(bbq.id);
    assert.equal(items.length, 1);
    assert.equal(items[0].category, 'Carnes');
    assert.equal(items[0].priceHistory.length, 1);
    assert.equal(items[0].priceHistory[0].price, 85);
  });
});
