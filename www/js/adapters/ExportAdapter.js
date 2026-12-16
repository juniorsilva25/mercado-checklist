/**
 * Classe base abstrata para exportadores da lista de compras (Padrão Adapter).
 */
export class ExportAdapter {
  /**
   * Valida se a lista possui itens antes da exportação.
   * @param {import('../models/ShoppingList.js').ShoppingList} shoppingList
   */
  assertNotEmpty(shoppingList) {
    if (!shoppingList || shoppingList.isEmpty) {
      throw new Error('Adicione ao menos um item na lista antes de exportar.');
    }
  }

  /**
   * Executa a exportação da lista no formato concreto do adapter.
   * @param {import('../models/ShoppingList.js').ShoppingList} _shoppingList
   * @returns {Promise<{ ok: boolean, message: string, method?: string }>}
   */
  async export(_shoppingList) {
    throw new Error('Método export(shoppingList) deve ser implementado pela subclasse.');
  }
}
