import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Hono } from 'hono'

vi.mock('../../api/src/middleware/auth.middleware.js', () => ({
    authMiddleware: async (c: any, next: any) => { c.set('userId', 'u1'); await next() }
}))
vi.mock('../../api/src/middleware/requireVerified.middleware.js', () => ({ requireVerified: async (_c: any, next: any) => { await next() } }))
vi.mock('../../api/src/services/recipes.service.js', () => ({
    recipeService: {
        getRecipeById: vi.fn(async () => ({ _id: 'r1', userId: 'u1', ingredients: [] })),
        createRecipe: vi.fn(async () => { throw new Error('DUPLICATE_NAME') }),
        updateRecipe: vi.fn(async () => { throw new Error('boom') })
    }
}))
vi.mock('../../api/src/services/recipeIngredientLink.service.js', () => ({
    recipeIngredientLinkService: {
        linkIngredients: vi.fn(async (_u: string, _h: null, input: any[]) => ({
            ingredients: input.map((i) => ({ ...i, inventoryItemId: 'n'.repeat(24) })),
            created: [{ _id: 'n'.repeat(24), name: 'New' }]
        }))
    }
}))
vi.mock('../../api/src/services/inventory.service.js', () => ({ inventoryService: { deleteInventory: vi.fn(async () => true) } }))
vi.mock('../../api/src/services/access.service.js', () => ({ accessService: { isMember: vi.fn(async () => false) } }))

import recipeRoutes from '../../api/src/routes/recipes.route.js'
import { recipeIngredientLinkService } from '../../api/src/services/recipeIngredientLink.service.js'
import { inventoryService } from '../../api/src/services/inventory.service.js'

const app = new Hono().route('/recipes', recipeRoutes)
const send = (method: string, path: string, body: object) =>
    app.request(path, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
const recipe = { title: 'T', author: 'A', instructions: ['x'], nutrition: [], difficulty: 'easy', ingredients: [{ name: 'New', quantity: 1 }] }

describe('recipe routes and auto-created items (STO-155)', () => {
    beforeEach(() => vi.clearAllMocks())

    it('a PATCH refused for the household creates no items', async () => {
        const res = await send('PATCH', '/recipes/r1', { householdId: 'f'.repeat(24), ingredients: [{ name: 'New', quantity: 1 }] })
        expect(res.status).toBe(403)
        expect(recipeIngredientLinkService.linkIngredients).not.toHaveBeenCalled()
    })

    it('removes the items it created when the save fails', async () => {
        expect((await send('POST', '/recipes', recipe)).status).toBe(400)
        expect((await send('PATCH', '/recipes/r1', { ingredients: [{ name: 'New', quantity: 1 }] })).status).toBe(500)
        expect(vi.mocked(inventoryService.deleteInventory).mock.calls).toEqual([['n'.repeat(24)], ['n'.repeat(24)]])
    })

    it('caps a recipe at 100 ingredients', async () => {
        const many = Array.from({ length: 101 }, (_, i) => ({ name: `Item ${i}`, quantity: 1 }))
        expect((await send('POST', '/recipes', { ...recipe, ingredients: many })).status).toBe(400)
        expect(recipeIngredientLinkService.linkIngredients).not.toHaveBeenCalled()
    })
})
