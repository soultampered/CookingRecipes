import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'
import type { ShoppingList, ShoppingListItem } from '../../api/src/types/shoppingList.js'

vi.hoisted(() => { process.env.JWT_SECRET = 'test-secret-'.repeat(4) })

// One in-memory list; reads and writes yield so parallel calls interleave, and
// replaceItems honours `rev` like the real filter.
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
vi.mock('../../api/src/models/user.model.js', () => ({
    userModel: { findById: vi.fn(async () => ({ emailVerified: true, mustResetPassword: false })) },
    stripPassword: (u: unknown) => u
}))
vi.mock('../../api/src/services/foodCategory.service.js', () => ({ categorizeItemName: vi.fn(async () => 'Other') }))
vi.mock('../../api/src/services/priceHistory.service.js', () => ({
    priceHistoryService: { suggestedPrice: vi.fn(async () => undefined), record: vi.fn(async () => {}) }
}))
vi.mock('../../api/src/services/shoppingListInventory.service.js', () => ({
    shoppingListInventoryService: { addCheckedItemToInventory: vi.fn(async () => ({})) }
}))

import jwt from 'jsonwebtoken'
import shoppingListRoute from '../../api/src/routes/shoppingList.route.js'
import { shoppingListService } from '../../api/src/services/shoppingList.service.js'
import { shoppingListInventoryService } from '../../api/src/services/shoppingListInventory.service.js'

const item = (name: string, checked = false): ShoppingListItem => ({ _id: new ObjectId(), name, quantity: 1, checked })
const ids = (items: ShoppingListItem[]) => items.map((i) => String(i._id))
const post = (path: string, body: object) =>
    shoppingListRoute.request(`/${doc._id}${path}`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            Authorization: `Bearer ${jwt.sign({ userId: 'u1', sid: 's1' }, process.env.JWT_SECRET!, { expiresIn: '15m' })}`
        },
        body: JSON.stringify(body)
    })

describe('shopping-list bulk actions (STO-169)', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        doc = { _id: new ObjectId(), name: 'Groceries', userId: 'u1', items: Array.from({ length: 10 }, (_, i) => item(`Item ${i}`)) }
    })

    it('keeps every check-off when 10 single toggles run at once', async () => {
        await Promise.all(ids(doc.items).map((id) => shoppingListService.toggleItemChecked('l1', id)))
        expect(doc.items.every((i) => i.checked)).toBe(true)
    })

    it('removes all 10 when 10 single removes run at once', async () => {
        await Promise.all(ids(doc.items).map((id) => shoppingListService.removeItem('l1', id)))
        expect(doc.items).toEqual([])
    })

    it('keeps an add that races a toggle', async () => {
        await Promise.all([
            shoppingListService.toggleItemChecked('l1', String(doc.items[0]._id)),
            shoppingListService.addItem('l1', { name: 'Bread', quantity: 1 })
        ])
        expect(doc.items[0].checked).toBe(true)
        expect(doc.items.map((i) => i.name)).toContain('Bread')
    })

    it('bulk-check checks exactly the selection in one write and syncs only newly checked items', async () => {
        doc.items[1].checked = true
        const selected = ids(doc.items.slice(0, 4))
        const res = await post('/items/bulk-check', { ids: selected, checked: true })
        expect(res.status).toBe(200)
        expect(doc.items.slice(0, 4).every((i) => i.checked)).toBe(true)
        expect(doc.items.slice(4).some((i) => i.checked)).toBe(false)
        expect(doc.rev).toBe(1)
        const synced = vi.mocked(shoppingListInventoryService.addCheckedItemToInventory).mock.calls.map((c) => c[1].name)
        expect(synced).toEqual(['Item 0', 'Item 2', 'Item 3'])
    })

    it('bulk-delete removes exactly the selection in one write', async () => {
        const selected = ids([doc.items[0], doc.items[5], doc.items[9]])
        const res = await post('/items/bulk-delete', { ids: selected })
        expect(res.status).toBe(200)
        expect(doc.items.map((i) => i.name)).toEqual(['Item 1', 'Item 2', 'Item 3', 'Item 4', 'Item 6', 'Item 7', 'Item 8'])
        expect(doc.rev).toBe(1)
    })

    it('refuses a list the caller cannot access', async () => {
        doc.userId = 'someone-else'
        expect((await post('/items/bulk-delete', { ids: ids(doc.items) })).status).toBe(403)
        expect(doc.items).toHaveLength(10)
    })
})
