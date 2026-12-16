import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ShoppingItem,
  ALLOWED_UNITS,
  CATEGORIES,
  DEFAULT_UNIT,
  DEFAULT_CATEGORY
} from '../www/js/models/ShoppingItem.js';

describe('ShoppingItem', () => {
  it('cria item válido, normaliza espaços e calcula subtotal corretamente', () => {
    const item = new ShoppingItem({
      desc: '  Arroz Integral  ',
      qtd: 2.5,
      unit: 'KG',
      price: 8.4,
      category: 'Mercearia'
    });

    assert.ok(typeof item.id === 'string' && item.id.length > 0);
    assert.equal(item.desc, 'Arroz Integral');
    assert.equal(item.qtd, 2.5);
    assert.equal(item.unit, 'KG');
    assert.equal(item.price, 8.4);
    assert.equal(item.category, 'Mercearia');
    assert.equal(item.done, false);
    assert.ok(!Number.isNaN(Date.parse(item.createdAt)));
    assert.equal(item.subtotal, 21);
  });

  it('aceita preço vazio, nulo, indefinido ou zero para lista pré-compra', () => {
    for (const price of ['', null, undefined, 0]) {
      const item = new ShoppingItem({
        desc: 'Feijão',
        qtd: 2,
        unit: 'UN',
        price,
        category: 'Mercearia'
      });
      assert.equal(item.price, 0);
      assert.equal(item.subtotal, 0);
    }
  });

  it('usa unidade e categoria padrão quando omitidas', () => {
    const item = new ShoppingItem({ desc: 'Sal', qtd: 1 });
    assert.equal(item.unit, DEFAULT_UNIT);
    assert.equal(item.category, DEFAULT_CATEGORY);
    assert.ok(ALLOWED_UNITS.includes(item.unit));
    assert.ok(CATEGORIES.includes(item.category));
  });

  it('bloqueia descrição vazia, quantidade <= 0, preço < 0, unidade e categoria inválidas', () => {
    assert.throws(() => new ShoppingItem(null), /Dados do item inválidos/);
    assert.throws(() => new ShoppingItem({ desc: '   ', qtd: 1 }), /nome do item/i);
    assert.throws(() => new ShoppingItem({ desc: 'Leite', qtd: 0 }), /maior que zero/i);
    assert.throws(() => new ShoppingItem({ desc: 'Leite', qtd: -3 }), /maior que zero/i);
    assert.throws(() => new ShoppingItem({ desc: 'Leite', qtd: 'abc' }), /maior que zero/i);
    assert.throws(() => new ShoppingItem({ desc: 'Leite', qtd: 1, price: -0.01 }), /negativo/i);
    assert.throws(() => new ShoppingItem({ desc: 'Leite', qtd: 1, unit: 'CX' }), /Unidade inválida/);
    assert.throws(() => new ShoppingItem({ desc: 'Leite', qtd: 1, category: 'Eletrônicos' }), /Categoria inválida/);
  });

  it('alterna estado concluído via toggle()', () => {
    const item = new ShoppingItem({ desc: 'Café', qtd: 1, price: 18 });
    assert.equal(item.done, false);
    assert.equal(item.toggle(), true);
    assert.equal(item.done, true);
    assert.equal(item.toggle(), false);
    assert.equal(item.done, false);
  });

  it('atualiza campos de forma atômica via update() sem corromper estado em caso de erro', () => {
    const item = new ShoppingItem({
      desc: 'Azeite',
      qtd: 1,
      unit: 'UN',
      price: 32,
      category: 'Mercearia'
    });

    item.update({ desc: 'Azeite Extra Virgem', qtd: 2, price: 35.5, done: true });
    assert.equal(item.desc, 'Azeite Extra Virgem');
    assert.equal(item.qtd, 2);
    assert.equal(item.price, 35.5);
    assert.equal(item.subtotal, 71);
    assert.equal(item.done, true);

    // Tentativa de atualização inválida deve lançar erro e preservar 100% do estado anterior
    assert.throws(() => {
      item.update({ desc: 'Nome Corrompido', qtd: 10, price: -5, category: 'Bebidas', done: false });
    }, /negativo/i);

    assert.equal(item.desc, 'Azeite Extra Virgem');
    assert.equal(item.qtd, 2);
    assert.equal(item.price, 35.5);
    assert.equal(item.category, 'Mercearia');
    assert.equal(item.done, true);
  });

  it('migra registros legados via fromRaw() e retorna null para registros corrompidos', () => {
    const legacy = ShoppingItem.fromRaw({
      desc: 'Banana Prata',
      qtd: 1.5,
      unit: 'KG',
      price: 6,
      done: 1
    });

    assert.ok(legacy instanceof ShoppingItem);
    assert.ok(legacy.id.length > 0);
    assert.equal(legacy.desc, 'Banana Prata');
    assert.equal(legacy.category, DEFAULT_CATEGORY);
    assert.equal(legacy.done, true);
    assert.ok(!Number.isNaN(Date.parse(legacy.createdAt)));

    // Unidade/categoria desconhecidas em dado legado caem nos padrões seguros
    const normalized = ShoppingItem.fromRaw({
      desc: 'Sabão',
      qtd: 1,
      unit: 'PACOTE',
      category: 'Inexistente',
      price: 10
    });
    assert.ok(normalized instanceof ShoppingItem);
    assert.equal(normalized.unit, DEFAULT_UNIT);
    assert.equal(normalized.category, DEFAULT_CATEGORY);

    // Registros corrompidos retornam null sem lançar exceção
    assert.equal(ShoppingItem.fromRaw(null), null);
    assert.equal(ShoppingItem.fromRaw('texto'), null);
    assert.equal(ShoppingItem.fromRaw({ desc: '', qtd: 1, price: 10 }), null);
    assert.equal(ShoppingItem.fromRaw({ desc: 'Item', qtd: -1, price: 10 }), null);
    assert.equal(ShoppingItem.fromRaw({ desc: 'Item', qtd: 1, price: -2 }), null);
  });

  it('serializa todos os campos esperados em toJSON()', () => {
    const item = new ShoppingItem({
      id: 'id-fixo-1',
      desc: 'Água Mineral',
      qtd: 6,
      unit: 'L',
      price: 2.5,
      category: 'Bebidas',
      done: true,
      createdAt: '2026-04-10T10:00:00.000Z'
    });

    assert.deepEqual(item.toJSON(), {
      id: 'id-fixo-1',
      desc: 'Água Mineral',
      qtd: 6,
      unit: 'L',
      price: 2.5,
      category: 'Bebidas',
      done: true,
      createdAt: '2026-04-10T10:00:00.000Z'
    });
  });
});
