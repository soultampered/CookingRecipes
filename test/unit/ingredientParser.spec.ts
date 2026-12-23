import { describe, it, expect } from 'vitest'
import { parseIngredient } from '../../api/src/services/ingredientParser.js'

const p = (line: string) => parseIngredient(line)

describe('parseIngredient (STO-154)', () => {
    it('moves leading preparation words into the note', () => {
        expect(p('finely chopped red onion')).toMatchObject({ name: 'red onion', note: 'finely chopped', kind: 'item' })
        expect(p('2 cups shredded romaine lettuce')).toMatchObject({ quantity: 2, unit: 'cup', name: 'romaine lettuce', note: 'shredded' })
        expect(p('1 large egg')).toMatchObject({ name: 'egg', note: 'large' })
        expect(p('3 peeled and diced potatoes')).toMatchObject({ name: 'potatoes', note: 'peeled and diced' })
    })

    it('keeps trailing preparation as the note, as before', () => {
        expect(p('1 red onion, finely chopped')).toMatchObject({ quantity: 1, name: 'red onion', note: 'finely chopped' })
        expect(p('1 1/2 cups flour, sifted')).toMatchObject({ quantity: 1.5, unit: 'cup', name: 'flour', note: 'sifted' })
        expect(p('3 cloves garlic, minced')).toMatchObject({ quantity: 3, unit: 'pcs', name: 'garlic', note: 'minced' })
    })

    it('keeps words that define the product', () => {
        expect(p('1 lb ground beef')).toMatchObject({ unit: 'lb', name: 'ground beef' })
        expect(p('2 tbsp dried oregano')).toMatchObject({ name: 'dried oregano' })
        expect(p('1 green pepper')).toMatchObject({ name: 'green pepper' })
        expect(p('2 eggs')).toMatchObject({ quantity: 2, unit: 'pcs', name: 'eggs', kind: 'item' })
        expect(p('2 eggs, beaten')).toMatchObject({ quantity: 2, unit: 'pcs', name: 'eggs', note: 'beaten' })
        expect(p('3 egg yolks')).toMatchObject({ quantity: 3, unit: 'pcs', name: 'egg yolks' })
    })

    it('never strips the whole name', () => {
        expect(p('2 large')).toMatchObject({ name: 'large' })
    })

    it('marks references to another recipe', () => {
        expect(p('1 recipe chipotle chicken')).toMatchObject({ quantity: 1, name: 'chipotle chicken', kind: 'reference' })
        expect(p('2 batches pizza dough')).toMatchObject({ name: 'pizza dough', kind: 'reference' })
        expect(p('homemade pesto (see recipe)')).toMatchObject({ name: 'pesto', kind: 'reference' })
        expect(p('1 cup tomato sauce, recipe follows')).toMatchObject({ name: 'tomato sauce', kind: 'reference' })
    })

    it('marks section headers', () => {
        expect(p('For the dressing:')).toMatchObject({ name: 'For the dressing', kind: 'header' })
        expect(p('Topping:')).toMatchObject({ kind: 'header' })
        expect(p('For the dressing')).toMatchObject({ kind: 'header' })
    })

    it('treats "to taste" as a note', () => {
        expect(p('salt and pepper, to taste')).toMatchObject({ name: 'salt and pepper', note: 'to taste', kind: 'item' })
        expect(p('salt to taste')).toMatchObject({ name: 'salt', note: 'to taste' })
    })
})
