import { listShoppingLists } from '#lib/api/shoppingLists.ts';
import { activePantry, pantryRestored } from '#lib/state/activePantry.svelte.ts';

export const load = async ({ depends }) => {
	depends('app:shopping-lists');
	depends('app:pantry');
	await pantryRestored;
	return { lists: await activePantry.load(listShoppingLists) };
};
