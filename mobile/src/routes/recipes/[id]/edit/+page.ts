import { getRecipe } from '#lib/api/recipes.ts';
import { listInventory } from '#lib/api/inventory.ts';

export const load = async ({ params }) => {
	// Inventory only feeds the name suggestions; ingredients carry their own names (STO-155).
	const [recipe, inventoryItems] = await Promise.all([getRecipe(params.id), listInventory({ household: 'all' })]);
	return { recipe, inventoryItems };
};
