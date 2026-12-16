import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ListPermissions, ROLE_LABELS } from '../www/js/models/ListPermissions.js';
import { LocalStorageRepository } from '../www/js/repositories/StorageRepository.js';
import { ShoppingItem } from '../www/js/models/ShoppingItem.js';

function createMockStorage(initialEntries = {}) {
  const store = new Map(Object.entries(initialEntries));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    _dump() {
      return Object.fromEntries(store.entries());
    }
  };
}

describe('ListPermissions (RBAC)', () => {
  it('aplica corretamente a matriz de capacidades para owner, admin, editor e viewer', () => {
    const owner = ListPermissions.fromRole('owner');
    assert.equal(owner.label, ROLE_LABELS.owner);
    assert.equal(owner.canRead, true);
    assert.equal(owner.canEditItems, true);
    assert.equal(owner.canManageMembers, true);
    assert.equal(owner.canEditSettings, true);
    assert.equal(owner.canDeleteList, true);
    assert.equal(owner.isOwner, true);
    assert.equal(owner.isReadOnly, false);
    assert.equal(owner.canModifyMember('admin'), true);
    assert.equal(owner.canModifyMember('editor'), true);
    assert.equal(owner.canModifyMember('viewer'), true);
    assert.equal(owner.canModifyMember('owner'), false);

    const admin = ListPermissions.fromRole('admin');
    assert.equal(admin.canRead, true);
    assert.equal(admin.canEditItems, true);
    assert.equal(admin.canManageMembers, true);
    assert.equal(admin.canEditSettings, true);
    assert.equal(admin.canDeleteList, false);
    assert.equal(admin.isOwner, false);
    assert.equal(admin.isReadOnly, false);
    assert.equal(admin.canModifyMember('editor'), true);
    assert.equal(admin.canModifyMember('owner'), false);

    const editor = ListPermissions.fromRole('editor');
    assert.equal(editor.canRead, true);
    assert.equal(editor.canEditItems, true);
    assert.equal(editor.canManageMembers, false);
    assert.equal(editor.canEditSettings, false);
    assert.equal(editor.canDeleteList, false);
    assert.equal(editor.isReadOnly, false);
    assert.equal(editor.canModifyMember('viewer'), false);

    const viewer = ListPermissions.fromRole('viewer');
    assert.equal(viewer.canRead, true);
    assert.equal(viewer.canEditItems, false);
    assert.equal(viewer.canManageMembers, false);
    assert.equal(viewer.canEditSettings, false);
    assert.equal(viewer.canDeleteList, false);
    assert.equal(viewer.isReadOnly, true);
    assert.equal(viewer.canModifyMember('viewer'), false);
  });

  it('aplica menor privilégio (viewer) para qualquer papel desconhecido ou inválido', () => {
    for (const invalidRole of ['superadmin', '', null, undefined, 123]) {
      const perms = ListPermissions.fromRole(invalidRole);
      assert.equal(perms.role, 'viewer');
      assert.equal(perms.isReadOnly, true);
      assert.equal(perms.canEditItems, false);
      assert.equal(perms.canManageMembers, false);
    }
  });
});

describe('LocalStorageRepository', () => {
  it('executa CRUD multi-lista e mantém isolamento de itens entre listas', async () => {
    const storage = createMockStorage();
    const repo = new LocalStorageRepository({ storage });

    const initialLists = await repo.getLists();
    assert.equal(initialLists.length, 1);
    assert.equal(initialLists[0].name, 'Compras do Mês');
    assert.equal(initialLists[0].role, 'owner');

    // Não permite excluir quando só há 1 lista
    await assert.rejects(() => repo.deleteList(initialLists[0].id), /pelo menos uma lista/i);

    const churrasco = await repo.createList({ name: 'Churrasco', budget: 250 });
    assert.equal(churrasco.name, 'Churrasco');
    assert.equal(churrasco.budget, 250);
    assert.equal((await repo.getLists()).length, 2);

    const updatedList = await repo.updateList(churrasco.id, { name: 'Churrasco Domingo', budget: 300 });
    assert.equal(updatedList.name, 'Churrasco Domingo');
    assert.equal(updatedList.budget, 300);

    const item1 = await repo.addListItem(churrasco.id, new ShoppingItem({ desc: 'Carvão', qtd: 2, price: 22 }));
    const item2 = await repo.addListItem(churrasco.id, { desc: 'Pão de Alho', qtd: 3, price: 14, done: true });

    // A primeira lista permanece isolada e vazia
    assert.equal((await repo.loadListItems(initialLists[0].id)).items.length, 0);
    assert.equal((await repo.loadListItems(churrasco.id)).items.length, 2);

    item1.update({ price: 25 });
    await repo.updateListItem(churrasco.id, item1);
    const afterUpdate = await repo.loadListItems(churrasco.id);
    assert.equal(afterUpdate.items.find((i) => i.id === item1.id).price, 25);

    const clearedDone = await repo.clearDoneItems(churrasco.id);
    assert.equal(clearedDone, 1);
    assert.equal((await repo.loadListItems(churrasco.id)).items.length, 1);

    await repo.removeListItem(churrasco.id, item1.id);
    assert.equal((await repo.loadListItems(churrasco.id)).items.length, 0);

    await repo.addListItem(churrasco.id, { desc: 'Gelo', qtd: 2, price: 12 });
    assert.equal(await repo.clearAllItems(churrasco.id), 1);

    await repo.deleteList(churrasco.id);
    assert.equal((await repo.getLists()).length, 1);
  });

  it('migra automaticamente registros legados da chave mercado_list para multi-lista', async () => {
    const storage = createMockStorage({
      mercado_list: JSON.stringify([
        { desc: 'Café Torrado', qtd: 2, unit: 'UN', price: 18.5, done: false },
        { desc: 'Leite', qtd: 4, unit: 'L', price: 5.5, done: true }
      ]),
      mercado_settings: JSON.stringify({ theme: 'dark', budget: 400 })
    });

    const repo = new LocalStorageRepository({ storage });
    const lists = await repo.getLists();
    assert.equal(lists.length, 1);
    assert.equal(lists[0].budget, 400);

    const loaded = await repo.loadListItems(lists[0].id);
    assert.equal(loaded.items.length, 2);
    assert.equal(loaded.items[0].desc, 'Café Torrado');
    assert.ok(loaded.items[0].id.length > 0);
    assert.equal(loaded.items[0].category, 'Outros');
    assert.ok(storage.getItem('mercado_lists_v2'));
  });

  it('recupera graciosamente em memória quando o JSON no localStorage está corrompido ou falha escrita', async () => {
    const originalError = console.error;
    const loggedErrors = [];
    console.error = (...args) => loggedErrors.push(args);

    try {
      const brokenStorage = createMockStorage({
        mercado_lists_v2: '{json-corrompido',
        mercado_list: '{tambem-corrompido'
      });

      const repo = new LocalStorageRepository({ storage: brokenStorage });
      const lists = await repo.getLists();
      assert.equal(lists.length, 1);
      assert.equal((await repo.loadListItems(lists[0].id)).items.length, 0);
      assert.ok(loggedErrors.length > 0);

      // Simula QuotaExceededError na escrita: deve manter fallback em memória sem lançar exceção
      const quotaStorage = {
        getItem: () => null,
        setItem: () => { throw new Error('QuotaExceededError'); }
      };
      const memRepo = new LocalStorageRepository({ storage: quotaStorage });
      const created = await memRepo.createList({ name: 'Lista em Memória' });
      assert.equal(memRepo.isUsingMemoryFallback, true);
      await memRepo.addListItem(created.id, { desc: 'Tomate', qtd: 1, price: 8 });
      const memLoaded = await memRepo.loadListItems(created.id);
      assert.equal(memLoaded.items.length, 1);
      assert.equal(memLoaded.items[0].desc, 'Tomate');
    } finally {
      console.error = originalError;
    }
  });
});
