import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ShoppingItem } from '../www/js/models/ShoppingItem.js';
import { ShoppingList } from '../www/js/models/ShoppingList.js';

describe('ShoppingList', () => {
  it('realiza CRUD completo (add, getById, update, toggle, remove, clearDone, clearAll)', () => {
    const list = new ShoppingList();
    assert.equal(list.isEmpty, true);

    const arroz = list.addItem({ desc: 'Arroz', qtd: 1, unit: 'KG', price: 25, category: 'Mercearia' });
    const maca = list.addItem(new ShoppingItem({ desc: 'Maçã', qtd: 2, unit: 'KG', price: 10, category: 'Hortifruti' }));
    const sabao = list.addItem({ desc: 'Sabão', qtd: 1, unit: 'UN', price: 12, category: 'Limpeza' });

    assert.equal(list.isEmpty, false);
    assert.equal(list.items.length, 3);
    assert.equal(list.getById(arroz.id).desc, 'Arroz');

    list.updateItem(arroz.id, { price: 28, qtd: 2 });
    assert.equal(list.getById(arroz.id).subtotal, 56);
    assert.throws(() => list.updateItem('nao-existe', { price: 10 }), /não encontrado/i);

    assert.equal(list.toggleItem(maca.id).done, true);
    assert.equal(list.toggleItem('nao-existe'), null);

    assert.equal(list.removeItem(sabao.id).id, sabao.id);
    assert.equal(list.removeItem('nao-existe'), null);
    assert.equal(list.items.length, 2);

    const removedDone = list.clearDone();
    assert.equal(removedDone, 1);
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0].id, arroz.id);

    const removedAll = list.clearAll();
    assert.equal(removedAll, 1);
    assert.equal(list.isEmpty, true);
  });

  it('calcula totais separados (inCartTotal, remainingTotal, grandTotal) e métricas de orçamento', () => {
    const list = new ShoppingList([], 100);
    list.addItem({ desc: 'Carne', qtd: 1, unit: 'KG', price: 45, category: 'Açougue & Frios', done: true });
    list.addItem({ desc: 'Suco', qtd: 2, unit: 'L', price: 10, category: 'Bebidas', done: true });
    list.addItem({ desc: 'Detergente', qtd: 3, unit: 'UN', price: 5, category: 'Limpeza', done: false });

    const totals = list.getTotals();
    assert.equal(totals.inCartTotal, 65);
    assert.equal(totals.remainingTotal, 15);
    assert.equal(totals.grandTotal, 80);
    assert.equal(totals.totalCount, 3);
    assert.equal(totals.doneCount, 2);
    assert.equal(totals.pendingCount, 1);
    assert.equal(totals.budget, 100);
    assert.equal(totals.budgetUsagePercent, 80);
    assert.equal(totals.budgetBalance, 20);

    // Excedendo o orçamento
    list.setBudget(50);
    const overTotals = list.getTotals();
    assert.equal(overTotals.budgetUsagePercent, 160);
    assert.equal(overTotals.budgetBalance, -30);

    // Limpando orçamento com 0 / '' / null e bloqueando negativo
    list.setBudget(0);
    assert.equal(list.budget, null);
    assert.equal(list.getTotals().budgetBalance, null);
    assert.throws(() => list.setBudget(-10), /não negativo/i);
  });

  it('filtra por status, categoria, busca sem acento e ordena por status/categoria/nome', () => {
    const list = new ShoppingList();
    list.addItem({ desc: 'Vela', qtd: 1, unit: 'UN', price: 5, category: 'Outros', done: false });
    list.addItem({ desc: 'Maçã Gala', qtd: 2, unit: 'KG', price: 9, category: 'Hortifruti', done: false });
    list.addItem({ desc: 'Abacate', qtd: 1, unit: 'KG', price: 7, category: 'Hortifruti', done: false });
    list.addItem({ desc: 'Picanha', qtd: 1, unit: 'KG', price: 70, category: 'Açougue & Frios', done: true });

    // Ordenação padrão: pendentes antes de concluídos, depois ordem de CATEGORIES, depois alfabética
    const ordered = list.getFilteredItems().map((i) => i.desc);
    assert.deepEqual(ordered, ['Abacate', 'Maçã Gala', 'Vela', 'Picanha']);

    // Filtro por status
    list.setFilter('pending');
    assert.equal(list.getFilteredItems().length, 3);

    list.setFilter('done');
    assert.deepEqual(list.getFilteredItems().map((i) => i.desc), ['Picanha']);

    // Filtro por categoria
    list.setFilter('all');
    list.setCategoryFilter('Hortifruti');
    assert.deepEqual(list.getFilteredItems().map((i) => i.desc), ['Abacate', 'Maçã Gala']);

    // Busca sem acento na descrição
    list.setCategoryFilter('all');
    list.setSearchQuery('maca');
    assert.deepEqual(list.getFilteredItems().map((i) => i.desc), ['Maçã Gala']);

    // Busca sem acento na categoria
    list.setSearchQuery('acougue');
    assert.deepEqual(list.getFilteredItems().map((i) => i.desc), ['Picanha']);

    // Agrupamento por categoria na ordem padrão
    list.setSearchQuery('');
    const grouped = list.getGroupedByCategory();
    assert.deepEqual([...grouped.keys()], ['Hortifruti', 'Açougue & Frios', 'Outros']);
    assert.equal(list.toJSON().length, 4);
  });
});
