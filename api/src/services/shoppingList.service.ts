import { ObjectId } from "mongodb";
import { shoppingListModel } from "../models/index.js";
import type { ShoppingList, ShoppingListItem } from "../types/shoppingList.js";
import { categorizeItemName } from "./foodCategory.service.js";
import { priceHistoryService } from "./priceHistory.service.js";
import { featuresService } from "./features.service.js";
import { convert } from "./unitConversion.js";

type IncomingItem = Omit<ShoppingListItem, "_id"> & { _id?: ObjectId | string };

function withIds(items: IncomingItem[]): ShoppingListItem[] {
    return items.map((i) => ({ ...i, _id: i._id ? new ObjectId(i._id.toString()) : new ObjectId() }));
}

// Restores ids stripped by the old PATCH bug.
async function repairItemIds(list: ShoppingList): Promise<ShoppingList> {
    if (list.items.every((i) => i._id)) return list;
    return shoppingListModel.update(list._id!.toString(), { items: withIds(list.items) });
}

// Enough for a burst of concurrent single adds from one screen.
const MAX_ITEM_WRITE_ATTEMPTS = 25;

function sameName(a: string, b: string) {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export const shoppingListService = {
    // Read, change, write only if nothing else wrote in between; else re-read and retry.
    // Parallel item writes used to overwrite each other (STO-167).
    async mutateItems(listId: string, change: (list: ShoppingList) => Promise<ShoppingListItem[]>) {
        for (let attempt = 0; attempt < MAX_ITEM_WRITE_ATTEMPTS; attempt++) {
            const list = await this.getShoppingListById(listId);
            const updated = await shoppingListModel.replaceItems(listId, await change(list), list.rev ?? 0);
            if (updated) return updated;
        }
        throw new Error("LIST_BUSY");
    },

    async getAllShoppingLists(userId: string, householdId: string | null = null) {
        const lists = await shoppingListModel.findByScope(userId, householdId);
        return Promise.all(lists.map(repairItemIds));
    },

    async getShoppingListById(id: string) {
        const list = await shoppingListModel.findById(id);
        if (!list) throw new Error("NOT_FOUND");
        return repairItemIds(list);
    },

    async createShoppingList(data: ShoppingList) {
        if (!data.name || !data.items) {
            throw new Error("INVALID_INPUT");
        }
        return shoppingListModel.create(data);
    },

    async updateShoppingList(
        id: string,
        data: Omit<Partial<ShoppingList>, "items"> & { items?: IncomingItem[]; ifUpdatedAt?: string }
    ) {
        const { ifUpdatedAt, ...rest } = data;
        const patch: Partial<ShoppingList> = { ...rest, items: rest.items ? withIds(rest.items) : undefined };
        if (!rest.items) delete patch.items;
        const updated = await shoppingListModel.update(id, patch, ifUpdatedAt ? new Date(ifUpdatedAt) : undefined);
        if (!updated) throw new Error("NOT_FOUND");
        return updated;
    },

    async deleteShoppingList(id: string) {
        const deleted = await shoppingListModel.delete(id);
        if (!deleted) throw new Error("NOT_FOUND");
        return true;
    },

    async addItem(listId: string, item: ShoppingListItem) {
        return this.addItems(listId, [item]);
    },

    // One write for many items (templates, recipe "add missing"), merged like single adds.
    async addItems(listId: string, incoming: ShoppingListItem[]) {
        // Lookups survive retries.
        const extras = new Map<number, { category: ShoppingListItem["category"]; price: ShoppingListItem["price"] }>();
        return this.mutateItems(listId, async (list) => {
            const items = [...list.items];
            for (const [index, item] of incoming.entries()) {
                // Case-insensitive dedupe, matching inventoryService.checkStock's pattern — without
                // this, adding "Milk" twice creates two separate rows instead of merging quantities.
                const at = items.findIndex((i) => sameName(i.name, item.name));
                if (at >= 0) {
                    const existing = items[at];
                    // Merge when units match or convert; else a new row.
                    const amount =
                        existing.unit === item.unit
                            ? item.quantity
                            : existing.unit && item.unit
                                ? convert(item.quantity, item.unit, existing.unit)
                                : null;
                    if (amount !== null) {
                        items[at] = { ...existing, quantity: Math.round((existing.quantity + amount) * 100) / 100 };
                        continue;
                    }
                    // A typed row has no unit; a measured add replaces its amount (STO-173).
                    if (!existing.unit && item.unit) {
                        items[at] = { ...existing, quantity: item.quantity, unit: item.unit };
                        continue;
                    }
                }
                if (!extras.has(index)) {
                    extras.set(index, {
                        // Category is always derived from the name, never client-supplied — see STO-18.
                        category: await categorizeItemName(item.name),
                        // Prefill the last price paid (at this store if known), once priceWatch (2.3) is on.
                        price:
                            item.price ??
                            (featuresService.isOn("priceWatch", list.userId)
                                ? await priceHistoryService.suggestedPrice(list.userId, item.name, list.store)
                                : undefined)
                    });
                }
                items.push({ ...item, ...extras.get(index)!, _id: new ObjectId() });
            }
            return items;
        });
    },

    async removeItem(listId: string, itemId: string) {
        return this.removeItems(listId, [itemId]);
    },

    // STO-169: bulk delete / "Clear checked" in one write.
    async removeItems(listId: string, itemIds: string[]) {
        const ids = new Set(itemIds);
        return this.mutateItems(listId, async (list) => list.items.filter((item) => !ids.has(item._id?.toString() ?? "")));
    },

    async toggleItemChecked(listId: string, itemId: string) {
        return this.mutateItems(listId, async (list) =>
            list.items.map((item) => (item._id?.toString() === itemId ? { ...item, checked: !item.checked } : item))
        );
    },

    // Sets (not flips) checked on many items in one write. `changed` = items whose state
    // this write actually changed, for the inventory/price side effects.
    async setItemsChecked(listId: string, itemIds: string[], checked: boolean) {
        const ids = new Set(itemIds);
        let changed: ShoppingListItem[] = [];
        const list = await this.mutateItems(listId, async (current) => {
            changed = [];
            return current.items.map((item) => {
                if (!ids.has(item._id?.toString() ?? "") || !!item.checked === checked) return item;
                const next = { ...item, checked };
                changed.push(next);
                return next;
            });
        });
        return { list, changed };
    }
};
