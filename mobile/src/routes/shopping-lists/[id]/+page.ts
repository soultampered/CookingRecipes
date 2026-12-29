import { getShoppingList } from '#lib/api/shoppingLists.ts';
import { listInventory } from '#lib/api/inventory.ts';
import { getPriceInsights, type PriceInsight } from '#lib/api/prices.ts';
import { getIntegrationStatus } from '#lib/api/integrations.ts';
import { restockQuantity } from '#lib/utils/lowStock.ts';
import type { Unit } from '#lib/types/unit.ts';

export const load = async ({ params, depends }) => {
	depends(`app:shopping-list:${params.id}`);
	// All loads start together; price hints wait only for the list.
	const listRequest = getShoppingList(params.id);
	// Never block the list on price hints.
	const pricesRequest = listRequest
		.then((l) => getPriceInsights(l.items.map((i) => i.name)))
		.catch((): Record<string, PriceInsight> => ({}));
	// Only offer Instacart when the server has a key.
	const integrationsRequest = getIntegrationStatus().catch(() => ({ instacart: false }));
	const [list, inventory] = await Promise.all([listRequest, listInventory()]);

	// STO-54: "recently used" names for quick-add chips, sourced from Inventory since
	// removeItem is destructive and retains no shopping-list history of its own (see ticket).
	// Most-recently-touched first, deduped case-insensitively, excluding names already on
	// this list so the chips only ever offer something worth tapping.
	const onList = new Set(list.items.map((i) => i.name.trim().toLowerCase()));
	const seen = new Set<string>();
	const recentItems: { name: string; quantity: number; unit: Unit }[] = [];
	for (const item of [...inventory].sort(
		(a, b) => new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime()
	)) {
		const key = item.name.trim().toLowerCase();
		if (!key || seen.has(key) || onList.has(key)) continue;
		seen.add(key);
		// STO-173: carry the unit and the amount to get back to the alert level.
		recentItems.push({ name: item.name, quantity: restockQuantity(item), unit: item.unit });
		if (recentItems.length >= 12) break;
	}

	const [prices, integrations] = await Promise.all([pricesRequest, integrationsRequest]);

	return { list, recentItems, prices, instacartEnabled: integrations.instacart };
};
