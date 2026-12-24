import { ObjectId } from 'mongodb';
import { connectToDatabase } from '../mongo.js';
import type { Recipe, NewRecipe } from '../types/recipe.js';

export const recipeModel = {
    findAll: async (userId: string): Promise<Recipe[]> => {
        const db = await connectToDatabase();
        return db.collection<Recipe>('recipes').find({ userId }).toArray();
    },

    // Yours plus household-shared.
    findAccessible: async (userId: string, householdIds: string[]): Promise<Recipe[]> => {
        const db = await connectToDatabase();
        return db.collection<Recipe>('recipes').find({ $or: [{ userId }, { householdId: { $in: householdIds } }] }).toArray();
    },

    // Unshares a household's recipes; userId limits it to one member's.
    unshareFromHousehold: async (householdId: string, userId?: string): Promise<void> => {
        const db = await connectToDatabase();
        await db.collection<Recipe>('recipes').updateMany(
            userId ? { householdId, userId } : { householdId },
            { $unset: { householdId: '' } }
        );
    },

    findById: async (id: string): Promise<Recipe> => {
        const db = await connectToDatabase();
        const recipe = await db.collection<Recipe>('recipes').findOne({
            _id: new ObjectId(id)
        });

        if (!recipe) {
            throw new Error(`Recipe with id "${id}" not found`);
        }
        return recipe;
    },

    create: async (data: NewRecipe): Promise<Recipe> => {
        const db = await connectToDatabase();
        const now = new Date();
        // Generated here rather than left to insertOne's auto-generation so `recipe` can be
        // fully typed as Recipe (which requires _id) without a second round-trip to
        // reattach result.insertedId afterward.
        const recipe: Recipe = {
            ...data,
            _id: new ObjectId(),
            createdAt: now,
            updatedAt: now
        };
        await db.collection<Recipe>('recipes').insertOne(recipe);
        return recipe;
    },

    unsetFields: async (id: string, fields: string[]): Promise<Recipe> => {
        const db = await connectToDatabase();
        const result = await db.collection<Recipe>('recipes').findOneAndUpdate(
            { _id: new ObjectId(id) },
            { $unset: Object.fromEntries(fields.map((f) => [f, ''])), $set: { updatedAt: new Date() } },
            { returnDocument: 'after' }
        );
        if (!result) throw new Error(`Recipe with id "${id}" not found`);
        return result;
    },

    countAccessible: async (ids: string[], userId: string, householdIds: string[]): Promise<number> => {
        const db = await connectToDatabase();
        return db.collection<Recipe>('recipes').countDocuments({
            _id: { $in: ids.map((id) => new ObjectId(id)) },
            $or: [{ userId }, { householdId: { $in: householdIds } }]
        });
    },

    countOwned: async (ids: string[], userId: string): Promise<number> => {
        const db = await connectToDatabase();
        return db.collection<Recipe>('recipes').countDocuments({ _id: { $in: ids.map((id) => new ObjectId(id)) }, userId });
    },

    update: async (id: string, data: Partial<Recipe>): Promise<Recipe> => {
        const db = await connectToDatabase();
        const now = new Date();
        const result = await db.collection<Recipe>('recipes').findOneAndUpdate(
            { _id: new ObjectId(id) },
            { $set: { ...data, updatedAt: now } },
            { returnDocument: 'after' }
        );
        if (!result) {
            throw new Error(`Recipe with id "${id}" not found`);
        }
        return result;
    },

    delete: async (id: string): Promise<boolean> => {
        const db = await connectToDatabase();
        const result = await db.collection<Recipe>('recipes').deleteOne({
            _id: new ObjectId(id)
        });
        return result.deletedCount > 0;
    },

    // STO-155: a deleted item's lines keep their text (name filled in for pre-backfill lines).
    detachInventoryItem: async (inventoryItemId: string, name: string): Promise<void> => {
        const db = await connectToDatabase();
        const recipes = db.collection<Recipe>('recipes');
        const filter = { 'ingredients.inventoryItemId': inventoryItemId };
        await recipes.updateMany(
            filter,
            { $set: { 'ingredients.$[i].name': name } },
            { arrayFilters: [{ 'i.inventoryItemId': inventoryItemId, 'i.name': { $exists: false } }] }
        );
        await recipes.updateMany(
            filter,
            { $unset: { 'ingredients.$[i].inventoryItemId': '' } },
            { arrayFilters: [{ 'i.inventoryItemId': inventoryItemId }] }
        );
    },

    // STO-155: links a new item to the owner's unlinked lines with the same name.
    linkUnlinkedByName: async (userId: string, name: string, inventoryItemId: string): Promise<void> => {
        const db = await connectToDatabase();
        const sameName = { $regex: `^${name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' };
        await db.collection<Recipe>('recipes').updateMany(
            { userId, ingredients: { $elemMatch: { inventoryItemId: { $exists: false }, name: sameName } } },
            { $set: { 'ingredients.$[i].inventoryItemId': inventoryItemId } },
            { arrayFilters: [{ 'i.inventoryItemId': { $exists: false }, 'i.name': sameName }] }
        );
    },

    findByShareToken: async (token: string): Promise<Recipe | null> => {
        if (typeof token !== 'string' || !token) return null;
        const db = await connectToDatabase();
        return db.collection<Recipe>('recipes').findOne({ shareToken: { $eq: token, $type: 'string' } });
    },

    deleteAllByUserId: async (userId: string): Promise<number> => {
        const db = await connectToDatabase();
        const result = await db.collection<Recipe>('recipes').deleteMany({ userId });
        return result.deletedCount;
    },
};
