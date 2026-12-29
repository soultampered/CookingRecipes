import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'

let inventory: { _id: ObjectId; name: string; unit: string }[] = []
const page = (ingredients: string[]) =>
    `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Taco salad', recipeIngredient: ingredients })}</script>`
let html = ''

vi.mock('../../api/src/services/safeFetch.js', () => ({
    safeFetch: vi.fn(async (url: string) => ({ body: Buffer.from(html), url: new URL(url) }))
}))
vi.mock('../../api/src/models/inventory.model.js', () => ({
    inventoryModel: { findAccessible: vi.fn(async () => inventory), findByIds: vi.fn(async () => []) }
}))
vi.mock('../../api/src/services/access.service.js', () => ({ accessService: { householdIdsFor: vi.fn(async () => []) } }))
vi.mock('../../api/src/services/inventory.service.js', () => ({
    inventoryService: {
        createInventory: vi.fn(async (data: { name: string; unit: string }) => ({ ...data, _id: new ObjectId() })),
        deleteInventory: vi.fn(async () => {})
    }
}))
vi.mock('../../api/src/services/recipes.service.js', () => ({
    recipeService: { createRecipe: vi.fn(async (r: object) => ({ ...r, _id: 'r1' })) }
}))
vi.mock('../../api/src/services/photo.service.js', () => ({ photoService: { upload: vi.fn() } }))

import { recipeImportService } from '../../api/src/services/recipeImport.service.js'
import { inventoryService } from '../../api/src/services/inventory.service.js'

const LINES = [
    '1 red onion, finely chopped',
    'finely chopped red onion',
    '2 cups shredded romaine lettuce',
    '1 recipe chipotle chicken',
    'For the dressing:',
    'salt and pepper, to taste'
]

describe('recipe import inventory items (STO-154, STO-155)', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        inventory = []
        html = page(LINES)
    })

    it('creates only the real items, keeps every line with its note, and leaves the reference as text', async () => {
        const result = await recipeImportService.importFromUrl('u1', 'https://example.com/r')
        const created = vi.mocked(inventoryService.createInventory).mock.calls.map((c) => c[0].name)
        expect(created).toEqual(['Red onion', 'Romaine lettuce', 'Salt and pepper'])
        expect(result.createdInventory.map((c) => c.name)).toEqual(created)
        expect(result.createdInventoryNames).toEqual(created)
        expect(result.notAdded).toEqual([])
        const ings = result.recipe.ingredients
        // Header dropped; the other recipe stays as an unlinked line.
        expect(ings.map((i) => [i.name, i.note ?? null, !!i.inventoryItemId])).toEqual([
            ['Red onion', 'finely chopped', true],
            ['Red onion', 'finely chopped', true],
            ['Romaine lettuce', 'shredded', true],
            ['recipe chipotle chicken', null, false],
            ['Salt and pepper', 'to taste', true]
        ])
        // Both onion lines point at the one new item.
        expect(ings[0].inventoryItemId).toBe(ings[1].inventoryItemId)
    })

    it('links to an existing item instead of creating one', async () => {
        inventory = [{ _id: new ObjectId(), name: 'Red onion', unit: 'pcs' }]
        const result = await recipeImportService.importFromUrl('u1', 'https://example.com/r')
        const created = vi.mocked(inventoryService.createInventory).mock.calls.map((c) => c[0].name)
        expect(created).not.toContain('Red onion')
        expect(result.recipe.ingredients[0].inventoryItemId).toBe(String(inventory[0]._id))
        expect(result.recipe.ingredients[1].inventoryItemId).toBe(String(inventory[0]._id))
    })

    it('imports the BBC Good Food pancake lines without junk items (STO-171)', async () => {
        html = page([
            '100g plain flour',
            '2 large eggs',
            '300ml milk',
            '1 tbsp sunflower or vegetable oil plus a little extra for frying',
            'lemon wedges to serve (optional)',
            'caster sugar to serve (optional)'
        ])
        const result = await recipeImportService.importFromUrl('u1', 'https://example.com/r')
        const created = vi.mocked(inventoryService.createInventory).mock.calls.map((c) => c[0].name)
        expect(created).toEqual(['Plain flour', 'Eggs', 'Milk', 'Sunflower or vegetable oil', 'Lemon wedges', 'Caster sugar'])
        expect(created.some((n) => /\d|serve|frying|plus/i.test(n))).toBe(false)
        expect(result.recipe.ingredients.map((i) => [i.quantity, i.unit, i.name, i.note ?? null])).toEqual([
            [100, 'g', 'Plain flour', null],
            [2, 'pcs', 'Eggs', 'large'],
            [300, 'ml', 'Milk', null],
            [1, 'tbsp', 'Sunflower or vegetable oil', 'plus a little extra for frying'],
            [1, 'pcs', 'Lemon wedges', 'to serve, optional'],
            [1, 'pcs', 'Caster sugar', 'to serve, optional']
        ])
    })
})
