import { getRecipe, listRecipes } from '#lib/api/recipes.ts';
import { getInventoryItem } from '#lib/api/inventory.ts';
import type { Inventory } from '#lib/types/inventory.ts';

export const load = async ({ params, depends }) => {
	depends(`app:recipe:${params.id}`);
	depends('app:recipes');
	const [recipe, allRecipes] = await Promise.all([getRecipe(params.id), listRecipes()]);

	// Names live on the ingredient (STO-155); linked items are fetched for stock checks.
	// Per id, because a shared recipe can link another member's items.
	const uniqueIds = [...new Set(recipe.ingredients.flatMap((i) => (i.inventoryItemId ? [i.inventoryItemId] : [])))];
	const results = await Promise.allSettled(uniqueIds.map((id) => getInventoryItem(id)));
	const inventory: Record<string, Inventory> = {};
	results.forEach((result, index) => {
		if (result.status === 'fulfilled') inventory[uniqueIds[index]] = result.value;
	});

	return { recipe, inventory, allRecipes };
};
