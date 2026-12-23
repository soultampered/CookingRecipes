import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'
import type { ShoppingList } from '../../api/src/types/shoppingList.js'

// One in-memory list. Every read and write yields, so parallel calls interleave the way
// concurrent requests do; replaceItems honours `rev` like the real findOneAndUpdate filter.
let doc: ShoppingList
const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3))
const clone = (l: ShoppingList) => ({ ...l, items: l.items.map((i) => ({ ...i })) })

vi.mock('../../api/src/models/index.js', () => ({
    shoppingListModel: {
        findById: vi.fn(async () => {
            await tick()
            return clone(doc)
        }),
        update: vi.fn(),
        replaceItems: vi.fn(async (_id: string, items: ShoppingList['items'], rev: number) => {
            await tick()
            if ((doc.rev ?? 0) !== rev) return null
            doc = { ...doc, items: items.map((i) => ({ ...i })), rev: (doc.rev ?? 0) + 1 }
            return clone(doc)
        })
    }
}))
vi.mock('../../api/src/services/foodCategory.service.js', () => ({ categorizeItemName: vi.fn(async () => 'Other') }))
vi.mock('../../api/src/services/priceHistory.service.js', () => ({ priceHistoryService: { suggestedPrice: vi.fn(async () => undefined) } }))

import { shoppingListService } from '../../api/src/services/shoppingList.service.js'

describe('concurrent shopping-list item writes (STO-167)', () => {
    beforeEach(() => {
        doc = { _id: new ObjectId(), name: 'Groceries', userId: 'u1', items: [] }
    })

    it('keeps all 10 items when 10 adds run at once', async () => {
        const names = Array.from({ length: 10 }, (_, i) => `Item ${i}`)
        await Promise.all(names.map((name) => shoppingListService.addItem('l1', { name, quantity: 1 })))
        expect(doc.items.map((i) => i.name).sort()).toEqual([...names].sort())
        expect(new Set(doc.items.map((i) => String(i._id))).size).toBe(10)
    })

    it('merges concurrent adds of the same item instead of losing one', async () => {
        await Promise.all([1, 2, 3].map((quantity) => shoppingListService.addItem('l1', { name: 'Milk', quantity })))
        expect(doc.items).toHaveLength(1)
        expect(doc.items[0]).toMatchObject({ name: 'Milk', quantity: 6 })
    })

    it('adds a batch in one write, merging names inside the batch and with the list', async () => {
        doc.items = [{ _id: new ObjectId(), name: 'eggs', quantity: 6 }]
        await shoppingListService.addItems('l1', [
            { name: 'Eggs', quantity: 6 },
            { name: 'Olive oil', quantity: 1 },
            { name: 'Coffee', quantity: 1 },
            { name: 'coffee', quantity: 2 }
        ])
        expect(doc.items.map((i) => [i.name, i.quantity])).toEqual([
            ['eggs', 12],
            ['Olive oil', 1],
            ['Coffee', 3]
        ])
        expect(doc.rev).toBe(1)
    })
})
