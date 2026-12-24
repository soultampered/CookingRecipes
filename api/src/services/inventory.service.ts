import { inventoryModel } from "../models/index.js";
import { InventoryAdjustError, type Inventory, type InventoryAdjustment, type NewInventory } from "../types/inventory.js"
import { categorizeItemName } from "./foodCategory.service.js";
import { restockService } from "./restock.service.js";
import { accessService } from "./access.service.js";
import { recipeModel } from "../models/recipe.model.js";
import type { InventoryEventSource } from "../types/inventoryEvent.js";

export const inventoryService = {
    // One pantry; householdId null = personal.
    async getAllInventory(userId: string, category?: string, householdId: string | null = null) {
        const items = await inventoryModel.findByScope(userId, householdId);

        if (category) {
            return items.filter( i => i.category === category);
        }
        return items;
    },

    async getInventoryById(id: string) {
        const item = await inventoryModel.findById(id);
        if (!item) throw new Error("NOT_FOUND");
        return item;
    },

    async getInventoryItemsByIds(ids: string[]) {
        return inventoryModel.findByIds(ids);
    },

    async createInventory(data: NewInventory) {
        if (!data.name || data.quantity == null) {
            throw new Error("INVALID_INPUT");
        }
        // Category is always derived from the name, never client-supplied — see STO-18.
        const category = await categorizeItemName(data.name);
        const item = await inventoryModel.create({ ...data, category });
        // STO-155: recipe lines that were left as text get linked. The item is saved either way.
        await recipeModel.linkUnlinkedByName(item.userId, item.name, item._id.toString()).catch((err) => console.error("Failed to link recipes:", err));
        return item;
    },

    async updateInventory(id: string, data: Partial<Inventory>) {
        // Keep category in sync with name if the item is being renamed; otherwise leave
        // the existing (already-derived) category alone.
        // Leftovers keep their category through a rename.
        let patch = data;
        const existing = await inventoryModel.findById(id);
        if (data.name) {
            const category = existing.category === "Leftovers" ? "Leftovers" : await categorizeItemName(data.name);
            patch = { ...data, category };
        }
        const updated = await inventoryModel.update(id, patch);
        if (!updated) throw new Error("NOT_FOUND");
        if (data.quantity != null && data.quantity !== existing.quantity) {
            await restockService.log(existing.userId, [{ itemId: id, delta: data.quantity - existing.quantity }], "manual");
        }
        return updated;
    },

    // Skips name-derived categorization on purpose.
    async createLeftover(userId: string, recipeId: string, recipeTitle: string, servings: number, expiresInDays: number) {
        return inventoryModel.create({
            name: `Leftover ${recipeTitle}`.slice(0, 200),
            quantity: servings,
            unit: "pcs",
            category: "Leftovers",
            expirationDte: new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000),
            notes: `Servings of ${recipeTitle}`.slice(0, 1000),
            leftoverOfRecipeId: recipeId,
            userId
        });
    },

    async deleteInventory(id: string) {
        const item = await inventoryModel.findById(id).catch(() => null);
        const deleted = await inventoryModel.delete(id);
        if (!deleted) throw new Error("NOT_FOUND");
        // STO-155: recipes keep the line as text instead of a dangling link.
        // Never fails the delete, which has already happened.
        if (item) await recipeModel.detachInventoryItem(id, item.name).catch((err) => console.error("Failed to detach recipes:", err));
        return true;
    },

    async adjustQuantity(id: string, amount: number) {
        const item = await inventoryModel.findById(id);
        if (!item) throw new Error("NOT_FOUND");

        const newQuantity = (item.quantity ?? 0) + amount;
        if (newQuantity < 0) throw new Error("INSUFFICIENT_STOCK");

        const updated = await inventoryModel.update(id, { quantity: newQuantity });
        // Only caller is the shopping-list check-off sync.
        await restockService.log(item.userId, [{ itemId: id, delta: amount }], "shopping");
        return updated;
    },

    async checkStock(userId: string, itemName: string, householdId: string | null = null) {
        const items = await inventoryModel.findByScope(userId, householdId);
        return items.find(i => i.name.toLowerCase() === itemName.toLowerCase()) ?? null;
    },

    async bulkAdjust(items: { id: string; amount: number }[]) {
        return Promise.all(
            items.map(({ id, amount }) => this.adjustQuantity(id, amount))
        );
    },

    // All-or-nothing: pre-check ownership + stock, conditional $inc each, roll back on a lost race.
    async applyAdjustments(
        userId: string,
        adjustments: InventoryAdjustment[],
        source: InventoryEventSource = "adjust"
    ): Promise<Inventory[]> {
        const merged = new Map<string, number>();
        for (const { id, amount } of adjustments) {
            merged.set(id, Math.round(((merged.get(id) ?? 0) + amount) * 1000) / 1000);
        }
        const ids = [...merged.keys()];
        const items = await inventoryModel.findByIds(ids);
        const byId = new Map(items.map((i) => [i._id.toString(), i]));

        const missing = ids.filter((id) => !byId.has(id));
        if (missing.length) throw new InventoryAdjustError("INGREDIENT_NOT_FOUND", missing);
        const householdIds = await accessService.householdIdsFor(userId);
        const foreign = ids.filter((id) => {
            const item = byId.get(id)!;
            return item.householdId ? !householdIds.includes(item.householdId) : item.userId !== userId;
        });
        if (foreign.length) throw new InventoryAdjustError("FORBIDDEN", foreign);
        const short = ids.filter((id) => (byId.get(id)!.quantity ?? 0) + merged.get(id)! < 0);
        if (short.length) throw new InventoryAdjustError("INSUFFICIENT_STOCK", short);

        // Best-effort rollback if a decrement loses a race. A crash mid-loop needs a transaction (replica set only).
        const applied: [string, number][] = [];
        for (const [id, amount] of merged) {
            if (amount === 0) continue;
            if (amount > 0) {
                await inventoryModel.increment(id, amount);
            } else if (!(await inventoryModel.decrementIfAvailable(id, -amount))) {
                for (const [doneId, doneAmount] of applied) await inventoryModel.increment(doneId, -doneAmount);
                throw new InventoryAdjustError("INSUFFICIENT_STOCK", [id]);
            }
            applied.push([id, amount]);
        }
        await restockService.log(userId, applied.map(([itemId, delta]) => ({ itemId, delta })), source);
        return inventoryModel.findByIds(ids);
    },
}