import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'

type Item = { _id: ObjectId; name: string; unit: string; userId: string; householdId?: string | null }
let reachable: Item[] = []
let foreign: Item[] = []

vi.mock('../../api/src/models/inventory.model.js', () => ({
    inventoryModel: {
        findAccessible: vi.fn(async () => reachable),
        findByIds: vi.fn(async (ids: string[]) => foreign.filter((i) => ids.includes(String(i._id)))),
        findById: vi.fn(async (id: string) => [...reachable, ...foreign].find((i) => String(i._id) === id) ?? null),
        create: vi.fn(async (data: object) => ({ ...data, _id: new ObjectId() })),
        delete: vi.fn(async () => true)
    }
}))
vi.mock('../../api/src/models/index.js', async () => ({
    inventoryModel: (await import('../../api/src/models/inventory.model.js')).inventoryModel
}))
vi.mock('../../api/src/models/recipe.model.js', () => ({
    recipeModel: { linkUnlinkedByName: vi.fn(async () => {}), detachInventoryItem: vi.fn(async () => {}) }
}))
vi.mock('../../api/src/services/access.service.js', () => ({ accessService: { householdIdsFor: vi.fn(async () => ['h1']) } }))
vi.mock('../../api/src/services/foodCategory.service.js', () => ({ categorizeItemName: vi.fn(async () => 'Produce') }))

import { recipeIngredientLinkService } from '../../api/src/services/recipeIngredientLink.service.js'
import { inventoryService } from '../../api/src/services/inventory.service.js'
import { inventoryModel } from '../../api/src/models/inventory.model.js'
import { recipeModel } from '../../api/src/models/recipe.model.js'
import { isStockable } from '../../api/src/services/ingredientParser.js'

const item = (name: string, over: Partial<Item> = {}): Item => ({ _id: new ObjectId(), name, unit: 'pcs', userId: 'u1', ...over })
const link = (input: object[]) => recipeIngredientLinkService.linkIngredients('u1', null, input as any)

describe('linkIngredients (STO-155)', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        reachable = []
        foreign = []
    })

    it('links a typed name to an existing item and creates nothing', async () => {
        const onion = item('Red onion')
        reachable = [onion]
        const { ingredients, created } = await link([{ name: 'red onion', quantity: 1, note: 'finely chopped' }])
        expect(ingredients).toEqual([{ name: 'red onion', quantity: 1, note: 'finely chopped', inventoryItemId: String(onion._id) }])
        expect(created).toEqual([])
        expect(inventoryModel.create).not.toHaveBeenCalled()
    })

    it('creates one 0-quantity item for a new name, matching on the cleaned name, and reuses it', async () => {
        const { ingredients, created } = await link([
            { name: 'finely chopped shallot', quantity: 2, unit: 'pcs' },
            { name: 'Shallots', quantity: 1 }
        ])
        expect(created.map((c) => c.name)).toEqual(['Shallot'])
        expect(vi.mocked(inventoryModel.create).mock.calls[0][0]).toMatchObject({ name: 'Shallot', quantity: 0, unit: 'pcs', userId: 'u1' })
        expect(ingredients[0].name).toBe('finely chopped shallot')
        expect(ingredients[1].inventoryItemId).toBe(ingredients[0].inventoryItemId)
    })

    it('matches singular and plural either way', async () => {
        const shallots = item('Shallots')
        const egg = item('Egg')
        reachable = [shallots, egg]
        const { ingredients, created } = await link([{ name: 'shallot', quantity: 1 }, { name: 'Eggs', quantity: 2 }])
        expect(ingredients.map((i) => i.inventoryItemId)).toEqual([String(shallots._id), String(egg._id)])
        expect(created).toEqual([])
    })

    it('leaves water, other recipes and headers as text with no item', async () => {
        const { ingredients, created } = await link([
            { name: 'Water', quantity: 2, unit: 'cup' },
            { name: '1 recipe chipotle chicken', quantity: 1 },
            { name: 'For the dressing:', quantity: 1 }
        ])
        expect(created).toEqual([])
        expect(ingredients.every((i) => !('inventoryItemId' in i))).toBe(true)
    })

    it('prefers the target pantry, then other reachable pantries', async () => {
        const shared = item('Butter', { householdId: 'h1' })
        const mine = item('Butter')
        reachable = [shared, mine]
        expect((await link([{ name: 'butter', quantity: 1 }])).ingredients[0].inventoryItemId).toBe(String(mine._id))
        reachable = [shared]
        expect((await link([{ name: 'unsalted butter', quantity: 1 }])).ingredients[0].inventoryItemId).toBe(String(shared._id))
    })

    it('keeps a reachable link but re-links an id the user can no longer reach', async () => {
        const mine = item('Eggs')
        const other = item('Flour', { userId: 'u9' })
        reachable = [mine]
        foreign = [other]
        const { ingredients } = await link([
            { name: 'Eggs', quantity: 2, inventoryItemId: String(mine._id) },
            { name: 'Flour', quantity: 1, inventoryItemId: String(other._id) }
        ])
        expect(ingredients[0].inventoryItemId).toBe(String(mine._id))
        expect(ingredients[1].inventoryItemId).not.toBe(String(other._id))
    })

    it('names id-only ingredients from older builds', async () => {
        const mine = item('Sugar')
        const gone = item('Saffron', { userId: 'u9' })
        reachable = [mine]
        foreign = [gone]
        const { ingredients } = await link([
            { quantity: 1, inventoryItemId: String(mine._id) },
            { quantity: 1, inventoryItemId: String(gone._id) }
        ])
        expect(ingredients.map((i) => i.name)).toEqual(['Sugar', 'Saffron'])
    })

    it('never stores undefined keys', async () => {
        const { ingredients } = await link([{ name: 'Water', quantity: 1 }])
        expect(Object.keys(ingredients[0])).toEqual(['name', 'quantity'])
    })
})

describe('withNames (STO-155 read fallback)', () => {
    it('fills missing names from the item, or "Ingredient" if it is gone', async () => {
        const sugar = item('Sugar')
        foreign = [sugar]
        const [r] = await recipeIngredientLinkService.withNames([
            { ingredients: [{ quantity: 1, inventoryItemId: String(sugar._id) }, { quantity: 1, inventoryItemId: 'b'.repeat(24) }, { name: 'Salt', quantity: 1 }] as any }
        ])
        expect(r.ingredients.map((i) => i.name)).toEqual(['Sugar', 'Ingredient', 'Salt'])
    })
})

describe('isStockable (STO-155 classifier)', () => {
    it.each([
        ['Red onion', true],
        ['Sparkling water', true],
        ['watermelon', true],
        ['water', false],
        ['2 cups cold water', false],
        ['ice cubes', false],
        ['1 recipe chipotle chicken', false],
        ['pizza dough (see recipe)', false],
        ['For the dressing:', false]
    ])('%s → %s', (text, expected) => expect(isStockable(text)).toBe(expected))
})

describe('inventory hooks (STO-155)', () => {
    beforeEach(() => vi.clearAllMocks())

    it('a new item links the owner\'s unlinked lines of the same name', async () => {
        const created = await inventoryService.createInventory({ name: 'Ghee', quantity: 0, unit: 'g', userId: 'u1' } as any)
        expect(recipeModel.linkUnlinkedByName).toHaveBeenCalledWith('u1', 'Ghee', String(created._id))
    })

    it('a failed detach does not fail a delete that already happened', async () => {
        const ghee = item('Ghee')
        reachable = [ghee]
        vi.mocked(recipeModel.detachInventoryItem).mockRejectedValueOnce(new Error('db blip'))
        await expect(inventoryService.deleteInventory(String(ghee._id))).resolves.toBe(true)
    })

    it('deleting an item turns its recipe lines into text, keeping the name', async () => {
        const ghee = item('Ghee')
        reachable = [ghee]
        await inventoryService.deleteInventory(String(ghee._id))
        expect(recipeModel.detachInventoryItem).toHaveBeenCalledWith(String(ghee._id), 'Ghee')
    })
})
