import { getInventoryItem } from '#lib/api/inventory.ts';

export const load = async ({ params }) => {
	return { item: await getInventoryItem(params.id) };
};
