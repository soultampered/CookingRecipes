import { apiFetch } from './client';
import type { NewShoppingList, ShoppingList, ShoppingListItem } from '#lib/types/shoppingList.ts';

export function listShoppingLists(household?: string | null) {
	return apiFetch<ShoppingList[]>(`/shopping-lists${household ? `?household=${household}` : ''}`);
}

export function getShoppingList(id: string) {
	return apiFetch<ShoppingList>(`/shopping-lists/${id}`);
}

export function createShoppingList(data: NewShoppingList) {
	return apiFetch<ShoppingList>('/shopping-lists', { method: 'POST', body: JSON.stringify(data) });
}

export function updateShoppingList(id: string, patch: Partial<ShoppingList>) {
	return apiFetch<ShoppingList>(`/shopping-lists/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(patch)
	});
}

// Whole-array writes get 409 LIST_CHANGED if the list changed since it was loaded.
export function updateListItems(list: ShoppingList, items: ShoppingListItem[]) {
	return apiFetch<ShoppingList>(`/shopping-lists/${list._id}`, {
		method: 'PATCH',
		body: JSON.stringify({ items, ifUpdatedAt: list.updatedAt })
	});
}

export function deleteShoppingList(id: string) {
	return apiFetch<void>(`/shopping-lists/${id}`, { method: 'DELETE' });
}

export function addItem(listId: string, item: Omit<ShoppingListItem, '_id'>) {
	return apiFetch<ShoppingList>(`/shopping-lists/${listId}/items`, {
		method: 'POST',
		body: JSON.stringify(item)
	});
}

// One request for many items; parallel addItem calls used to drop items (STO-167).
export function addItems(listId: string, items: Omit<ShoppingListItem, '_id'>[]) {
	return apiFetch<ShoppingList>(`/shopping-lists/${listId}/items/bulk`, {
		method: 'POST',
		body: JSON.stringify({ items })
	});
}

export function removeItem(listId: string, itemId: string) {
	return apiFetch<ShoppingList>(`/shopping-lists/${listId}/items/${itemId}`, { method: 'DELETE' });
}

// STO-169: bulk actions in one write each (parallel calls dropped items).
export function setItemsChecked(listId: string, ids: string[], checked: boolean) {
	return apiFetch<ShoppingList>(`/shopping-lists/${listId}/items/bulk-check`, {
		method: 'POST',
		body: JSON.stringify({ ids, checked })
	});
}

export function removeItems(listId: string, ids: string[]) {
	return apiFetch<ShoppingList>(`/shopping-lists/${listId}/items/bulk-delete`, {
		method: 'POST',
		body: JSON.stringify({ ids })
	});
}

export function toggleItemChecked(listId: string, itemId: string) {
	return apiFetch<ShoppingList>(`/shopping-lists/${listId}/items/${itemId}`, { method: 'PATCH' });
}

export interface PlannedItem {
	inventoryItemId: string;
	name: string;
	unit: string;
	needed: number;
	have: number;
	toBuy: number;
	recipes: string[];
	unitMismatch: boolean;
	notInPantry?: boolean;
}

export type RecipeRequest = { recipeId: string; scale?: number };

export function previewFromRecipes(recipes: RecipeRequest[], householdId?: string | null) {
	return apiFetch<PlannedItem[]>('/shopping-lists/from-recipes/preview', {
		method: 'POST',
		body: JSON.stringify({ recipes, householdId })
	});
}

export function createFromRecipes(
	recipes: RecipeRequest[],
	options: { name?: string; listId?: string; householdId?: string | null } = {}
) {
	return apiFetch<ShoppingList>('/shopping-lists/from-recipes', {
		method: 'POST',
		body: JSON.stringify({ recipes, ...options })
	});
}
