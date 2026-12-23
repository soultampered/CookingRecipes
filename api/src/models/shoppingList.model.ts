import { ObjectId } from "mongodb";
import { connectToDatabase } from "../mongo.js";
import type { ShoppingList, NewShoppingList } from "../types/shoppingList.js";

export const shoppingListModel = {
    findAllByUserId: async (userId: string): Promise<ShoppingList[]> => {
        const db = await connectToDatabase();
        return db.collection<ShoppingList>("shoppingLists").find({ userId }).toArray();
    },

    findByScope: async (userId: string, householdId: string | null): Promise<ShoppingList[]> => {
        const db = await connectToDatabase();
        const query = householdId ? { householdId } : { userId, householdId: null };
        return db.collection<ShoppingList>("shoppingLists").find(query).toArray();
    },

    moveHousehold: async (fromHouseholdId: string, toUserId: string): Promise<void> => {
        const db = await connectToDatabase();
        await db.collection<ShoppingList>("shoppingLists").updateMany({ householdId: fromHouseholdId }, { $set: { householdId: null, userId: toUserId } });
    },

    deleteByHouseholdId: async (householdId: string): Promise<void> => {
        const db = await connectToDatabase();
        await db.collection<ShoppingList>("shoppingLists").deleteMany({ householdId });
    },

    deletePersonalByUserId: async (userId: string): Promise<number> => {
        const db = await connectToDatabase();
        const result = await db.collection<ShoppingList>("shoppingLists").deleteMany({ userId, householdId: null });
        return result.deletedCount;
    },

    findById: async (id: string): Promise<ShoppingList> => {
        const db = await connectToDatabase();
        const list = await db.collection<ShoppingList>("shoppingLists").findOne({
            _id: new ObjectId(id)
        });
        if (!list) {
            throw new Error(`Shopping List with id "${id}" not found`);
        }
        return list;
    },

    create: async (data: NewShoppingList): Promise<ShoppingList> => {
        const db = await connectToDatabase();
        const now = new Date();
        const list: ShoppingList = {
            ...data,
            createdAt: now,
            updatedAt: now
        };
        const result = await db.collection<ShoppingList>("shoppingLists").insertOne(list);
        return {
            ...list,
            _id: result.insertedId
        };
    },

    // Writes only if unchanged since (else LIST_CHANGED).
    update: async (id: string, data: Partial<ShoppingList>, expectedUpdatedAt?: Date): Promise<ShoppingList> => {
        const db = await connectToDatabase();
        const now = new Date();
        const filter = expectedUpdatedAt ? { _id: new ObjectId(id), updatedAt: expectedUpdatedAt } : { _id: new ObjectId(id) };
        const list = await db.collection<ShoppingList>("shoppingLists").findOneAndUpdate(
            filter,
            { $set: { ...data, updatedAt: now }, $inc: { rev: 1 } },
            { returnDocument: "after" }
        );
        if (!list && expectedUpdatedAt) {
            const exists = await db.collection<ShoppingList>("shoppingLists").countDocuments({ _id: new ObjectId(id) });
            if (exists) throw new Error("LIST_CHANGED");
        }
        if (!list) {
            throw new Error(`Shopping list with id "${id}" not found`);
        }
        return list;
    },

    // Writes items only if no other write landed since `rev` was read; null = lost the race.
    replaceItems: async (id: string, items: ShoppingList["items"], rev: number): Promise<ShoppingList | null> => {
        const db = await connectToDatabase();
        return db.collection<ShoppingList>("shoppingLists").findOneAndUpdate(
            { _id: new ObjectId(id), rev: rev ? rev : { $exists: false } },
            { $set: { items, updatedAt: new Date() }, $inc: { rev: 1 } },
            { returnDocument: "after" }
        );
    },

    delete: async (id: string): Promise<boolean> => {
        const db = await connectToDatabase();
        const list = await db.collection<ShoppingList>("shoppingLists").deleteOne({
            _id: new ObjectId(id)
        });
        return list.deletedCount > 0;
    },

    deleteAllByUserId: async (userId: string): Promise<number> => {
        const db = await connectToDatabase();
        const result = await db.collection<ShoppingList>("shoppingLists").deleteMany({ userId });
        return result.deletedCount;
    }
};
