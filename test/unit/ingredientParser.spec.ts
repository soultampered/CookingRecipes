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

    it('splits a number glued to its unit (STO-171)', () => {
        expect(p('100g plain flour')).toMatchObject({ quantity: 100, unit: 'g', name: 'plain flour' })
        expect(p('300ml milk')).toMatchObject({ quantity: 300, unit: 'ml', name: 'milk' })
        expect(p('1.5kg potatoes')).toMatchObject({ quantity: 1.5, unit: 'kg', name: 'potatoes' })
        expect(p('2tbsp olive oil')).toMatchObject({ quantity: 2, unit: 'tbsp', name: 'olive oil' })
        expect(p('2L water')).toMatchObject({ quantity: 2, unit: 'l', name: 'water' })
        expect(p('1/2tsp salt')).toMatchObject({ quantity: 0.5, unit: 'tsp', name: 'salt' })
        expect(p('3cloves garlic')).toMatchObject({ quantity: 3, unit: 'pcs', name: 'garlic' })
        expect(p('2eggs')).toMatchObject({ quantity: 2, unit: 'pcs', name: 'eggs' })
    })

    it('leaves numbers glued to non-units alone (STO-171)', () => {
        expect(p('7up')).toMatchObject({ quantity: 1, unit: 'pcs', name: '7up' })
        expect(p('2 cans 7up')).toMatchObject({ quantity: 2, unit: 'pcs', name: '7up' })
        expect(p('1 400g can chopped tomatoes')).toMatchObject({ quantity: 1, name: '400g can chopped tomatoes' })
        expect(p('1 1/2tsp salt')).toMatchObject({ quantity: 1.5, unit: 'tsp', name: 'salt' })
    })

    it('moves serving and prep tails into the note (STO-171)', () => {
        expect(p('lemon wedges to serve')).toMatchObject({ name: 'lemon wedges', note: 'to serve' })
        expect(p('oil, for frying')).toMatchObject({ name: 'oil', note: 'for frying' })
        expect(p('butter for greasing')).toMatchObject({ name: 'butter', note: 'for greasing' })
        expect(p('1 tbsp oil plus extra for frying')).toMatchObject({ quantity: 1, unit: 'tbsp', name: 'oil', note: 'plus extra for frying' })
        expect(p('1 tbsp sunflower or vegetable oil plus a little extra for frying')).toMatchObject({
            name: 'sunflower or vegetable oil',
            note: 'plus a little extra for frying'
        })
        expect(p('to serve')).toMatchObject({ name: 'to serve' })
    })

    it('keeps "(optional)" as a note (STO-171)', () => {
        expect(p('caster sugar to serve (optional)')).toMatchObject({ name: 'caster sugar', note: 'to serve, optional' })
        expect(p('1 tsp chilli flakes (optional)')).toMatchObject({ name: 'chilli flakes', note: 'optional' })
    })
})
