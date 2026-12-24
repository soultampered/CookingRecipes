import { inventoryModel } from "../models/inventory.model.js";
import { inventoryService } from "./inventory.service.js";
import { accessService } from "./access.service.js";
import { isStockable, parseIngredient } from "./ingredientParser.js";
import type { Recipe, RecipeIngredient } from "../types/recipe.js";
import type { Inventory } from "../types/inventory.js";

// STO-155: ingredients own their text; the inventory link is kept for the user.
export type IngredientInput = Omit<RecipeIngredient, "name"> & { name?: string };

const FALLBACK_NAME = "Ingredient";
const isObjectId = (id: string) => /^[0-9a-f]{24}$/i.test(id);

// Whole-word match (optional plural s), longest wins: "unsalted butter" → Butter, not Salt.
export function wholeWordMatch<T extends { name: string }>(ingredient: string, inventory: T[]): T | undefined {
    let best: T | undefined;
    for (const item of inventory) {
        const name = item.name.trim().toLowerCase();
        if (name.length < 3) continue;
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (!new RegExp(`(^|[^\\p{L}])${escaped}s?($|[^\\p{L}])`, "u").test(ingredient)) continue;
        if (!best || name.length > best.name.trim().length) best = item;
    }
    return best;
}

// Exact, then singular/plural either way ("shallot" ↔ "Shallots"), then whole word.
export function findInInventory<T extends { name: string }>(name: string, inventory: T[]): T | undefined {
    const key = name.trim().toLowerCase();
    const singular = (n: string) => n.trim().toLowerCase().replace(/s$/, "");
    return (
        inventory.find((i) => i.name.trim().toLowerCase() === key) ??
        inventory.find((i) => singular(i.name) === singular(key)) ??
        wholeWordMatch(key, inventory)
    );
}

// "red onion" → "Red onion" for new inventory items.
function sentenceCase(name: string): string {
    return name.charAt(0).toUpperCase() + name.slice(1);
}

// No undefined keys: the driver would store them as null.
function clean(i: RecipeIngredient): RecipeIngredient {
    const out: RecipeIngredient = { name: i.name, quantity: i.quantity };
    if (i.unit) out.unit = i.unit;
    if (i.note) out.note = i.note;
    if (i.inventoryItemId) out.inventoryItemId = i.inventoryItemId;
    return out;
}

export const recipeIngredientLinkService = {
    // Keeps reachable links, links the rest by name, and creates 0-quantity items (in the
    // given pantry) for stockable names nothing matches. Unstockable lines stay text.
    async linkIngredients(
        userId: string,
        householdId: string | null,
        input: IngredientInput[]
    ): Promise<{ ingredients: RecipeIngredient[]; created: { _id: string; name: string }[] }> {
        const reachable = await inventoryModel.findAccessible(userId, await accessService.householdIdsFor(userId));
        const byId = new Map(reachable.map((i) => [i._id.toString(), i]));
        // The target pantry wins over other pantries on a name match.
        const pantry = reachable.filter((i) => (i.householdId ?? null) === householdId);
        const others = reachable.filter((i) => (i.householdId ?? null) !== householdId);

        // Older builds send only an id; names for ids we can't link still come from the item.
        const unreachable = [...new Set(input.filter((i) => !i.name && i.inventoryItemId && !byId.has(i.inventoryItemId)).map((i) => i.inventoryItemId!))].filter(isObjectId);
        const foreignNames = new Map((unreachable.length ? await inventoryModel.findByIds(unreachable) : []).map((i) => [i._id.toString(), i.name]));

        const created: { _id: string; name: string }[] = [];
        const ingredients: RecipeIngredient[] = [];
        for (const ing of input) {
            const linked = ing.inventoryItemId ? byId.get(ing.inventoryItemId) : undefined;
            const name = ing.name?.trim() || linked?.name || (ing.inventoryItemId && foreignNames.get(ing.inventoryItemId)) || FALLBACK_NAME;
            const base = { ...ing, name, inventoryItemId: undefined };
            if (linked) {
                ingredients.push(clean({ ...base, inventoryItemId: ing.inventoryItemId }));
                continue;
            }
            if (!isStockable(name)) {
                ingredients.push(clean(base));
                continue;
            }
            // Match and create on the cleaned name, so prep words never reach inventory.
            const itemName = parseIngredient(name).name || name;
            let stock: Inventory | undefined = findInInventory(itemName, pantry) ?? findInInventory(itemName, others);
            if (!stock) {
                stock = await inventoryService.createInventory({
                    name: sentenceCase(itemName),
                    quantity: 0,
                    unit: ing.unit ?? "pcs",
                    userId,
                    ...(householdId ? { householdId } : {})
                });
                pantry.push(stock);
                created.push({ _id: stock._id.toString(), name: stock.name });
            }
            ingredients.push(clean({ ...base, inventoryItemId: stock._id.toString() }));
        }
        return { ingredients, created };
    },

    // Fills names on recipes saved before STO-155 (until the backfill has run everywhere).
    async withNames<T extends Pick<Recipe, "ingredients">>(recipes: T[]): Promise<T[]> {
        const ids = [
            ...new Set(recipes.flatMap((r) => (r.ingredients ?? []).filter((i) => !i.name && i.inventoryItemId).map((i) => i.inventoryItemId!)))
        ].filter(isObjectId);
        if (!ids.length) return recipes;
        const names = new Map((await inventoryModel.findByIds(ids)).map((i) => [i._id.toString(), i.name]));
        return recipes.map((r) => ({
            ...r,
            ingredients: r.ingredients.map((i) => (i.name ? i : { ...i, name: names.get(i.inventoryItemId!) ?? FALLBACK_NAME }))
        }));
    }
};
