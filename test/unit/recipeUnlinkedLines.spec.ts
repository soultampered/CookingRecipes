import { describe, it, expect, vi, beforeEach } from 'vitest'

const id = (c: string) => c.repeat(24)
// Mixed recipe (STO-155): two linked lines around water, another recipe, and a stockable
// line whose item was deleted (so it's text now).
const recipe = {
    _id: 'r1',
    userId: 'u1',
    title: 'Soup',
    ingredients: [
        { name: 'Onion', inventoryItemId: id('a'), quantity: 2 },
        { name: 'Water', quantity: 4, unit: 'cup' },
        { name: 'recipe chicken stock', quantity: 1 },
        { name: 'Carrot', inventoryItemId: id('b'), quantity: 3 },
        { name: 'Celery', quantity: 2 }
    ]
}
const stock = [
    { _id: id('a'), name: 'Onion', unit: 'pcs', quantity: 1 },
    { _id: id('b'), name: 'Carrot', unit: 'pcs', quantity: 5 }
]

vi.mock('../../api/src/services/recipes.service.js', () => ({
    recipeService: { getRecipeById: vi.fn(async () => recipe), getAccessibleRecipes: vi.fn(async () => [recipe]) }
}))
vi.mock('../../api/src/services/inventory.service.js', () => ({
    inventoryService: {
        applyAdjustments: vi.fn(async () => []),
        getInventoryItemsByIds: vi.fn(async (ids: string[]) => stock.filter((s) => ids.includes(s._id))),
        getAllInventory: vi.fn(async () => stock)
    }
}))
vi.mock('../../api/src/services/nutrition.service.js', () => ({ nutritionService: { logPreparation: vi.fn(async () => 'p1') } }))
vi.mock('../../api/src/services/access.service.js', () => ({
    accessService: { assertPantry: vi.fn(async () => undefined), canAccess: vi.fn(async () => true), householdIdsFor: vi.fn(async () => []) }
}))
vi.mock('../../api/src/models/inventory.model.js', () => ({
    inventoryModel: { findByIds: vi.fn(async () => []), findAccessible: vi.fn(async () => stock) }
}))
vi.mock('../../api/src/services/shoppingList.service.js', () => ({ shoppingListService: {} }))

import { recipeInventoryService } from '../../api/src/services/recipeInventory.service.js'
import { shoppingPlanService } from '../../api/src/services/shoppingPlan.service.js'
import { inventoryService } from '../../api/src/services/inventory.service.js'

describe('recipes with unlinked lines (STO-155)', () => {
    beforeEach(() => vi.clearAllMocks())

    it('Prepare deducts only linked lines, reports the rest, and keeps overrides on their rows', async () => {
        const result = await recipeInventoryService.deductIngredients('r1', 'u1', { overrides: [{ index: 3, quantity: 1 }] })
        expect(result.adjustments).toEqual([
            { id: id('a'), amount: -2 },
            { id: id('b'), amount: -1 }
        ])
        expect(result.skipped).toEqual(['Water', 'recipe chicken stock', 'Celery'])
        expect(vi.mocked(inventoryService.getInventoryItemsByIds).mock.calls[0][0]).toEqual([id('a'), id('b')])
    })

    it('an all-text recipe prepares without touching stock', async () => {
        const { recipeService } = await import('../../api/src/services/recipes.service.js')
        vi.mocked(recipeService.getRecipeById).mockResolvedValueOnce({ ...recipe, ingredients: [{ name: 'Water', quantity: 1 }] } as any)
        const result = await recipeInventoryService.deductIngredients('r1', 'u1')
        expect(result.adjustments).toEqual([])
        expect(inventoryService.applyAdjustments).not.toHaveBeenCalled()
    })

    it('missing ingredients only ever lists linked lines', async () => {
        const missing = await recipeInventoryService.getMissingIngredients('r1')
        expect(missing).toEqual([{ name: 'Onion', needed: 1, unit: 'pcs' }])
    })

    it('suggestions ignore unlinked lines', async () => {
        const { recipeService } = await import('../../api/src/services/recipes.service.js')
        vi.mocked(recipeService.getAccessibleRecipes).mockResolvedValueOnce([
            { ...recipe, ingredients: recipe.ingredients.map((i) => (i.name === 'Onion' ? { ...i, quantity: 1 } : i)) } as any
        ])
        expect((await recipeInventoryService.suggestRecipes('u1')).map((r) => r._id)).toEqual(['r1'])
    })

    it('meal-plan shopping buys a stockable text line by name and leaves water and other recipes out', async () => {
        const plan = await shoppingPlanService.plan('u1', [{ recipeId: 'r1' }])
        expect(plan.map((p) => [p.name, p.toBuy])).toEqual([
            ['Celery', 2],
            ['Onion', 1],
            ['Carrot', 0]
        ])
    })
})
