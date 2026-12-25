import { describe, it, expect } from 'vitest'
import { isLowStock, restockQuantity } from '../../mobile/src/lib/utils/lowStock'

describe('isLowStock (STO-173)', () => {
    it('is off without a threshold', () => {
        expect(isLowStock({ quantity: 0 })).toBe(false)
        expect(isLowStock({ quantity: 0, lowStockThreshold: null })).toBe(false)
    })

    it('flags below the threshold and clears at it', () => {
        expect(isLowStock({ quantity: 200, lowStockThreshold: 500 })).toBe(true)
        expect(isLowStock({ quantity: 500, lowStockThreshold: 500 })).toBe(false)
        expect(isLowStock({ quantity: 501, lowStockThreshold: 500 })).toBe(false)
    })

    it('still flags an empty item when the alert is 0', () => {
        expect(isLowStock({ quantity: 0, lowStockThreshold: 0 })).toBe(true)
        expect(isLowStock({ quantity: 1, lowStockThreshold: 0 })).toBe(false)
    })
})

describe('restockQuantity (STO-173)', () => {
    it('suggests the gap to the threshold', () => {
        expect(restockQuantity({ quantity: 200, lowStockThreshold: 500 })).toBe(300)
        expect(restockQuantity({ quantity: 0, lowStockThreshold: 6 })).toBe(6)
    })

    it('buying the suggestion clears the badge', () => {
        const item = { quantity: 0.25, lowStockThreshold: 1.5 }
        const after = { ...item, quantity: item.quantity + restockQuantity(item) }
        expect(isLowStock(after)).toBe(false)
    })

    it('rounds away float noise', () => {
        expect(restockQuantity({ quantity: 0.1, lowStockThreshold: 0.3 })).toBe(0.2)
    })

    it('falls back to 1 with no gap or no threshold', () => {
        expect(restockQuantity({ quantity: 0, lowStockThreshold: 0 })).toBe(1)
        expect(restockQuantity({ quantity: 5 })).toBe(1)
        expect(restockQuantity({ quantity: 700, lowStockThreshold: 500 })).toBe(1)
    })
})
