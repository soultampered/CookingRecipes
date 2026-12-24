// STO-155: gives every stored recipe ingredient its own name. Idempotent.
// - name missing: set it from the linked inventory item, or "Ingredient" if the item is gone
// - linked item gone: drop inventoryItemId (the line becomes plain text)
// Dry run by default; pass --apply to write.
// Usage: MONGO_URI=<uri> npx tsx api/src/scripts/backfillIngredientNames.ts [--apply]
import 'dotenv/config';
import { MongoClient, ObjectId } from 'mongodb';

interface Ingredient {
    name?: string;
    inventoryItemId?: string;
    [key: string]: unknown;
}

async function main() {
    const uri = process.env.MONGO_URI;
    if (!uri) throw new Error('MONGO_URI not defined');
    const apply = process.argv.includes('--apply');

    const client = new MongoClient(uri);
    try {
        await client.connect();
        const db = client.db();
        console.log(`${apply ? 'APPLY' : 'DRY RUN'} on database "${db.databaseName}"`);

        const recipes = db.collection<{ _id: ObjectId; title?: string; ingredients?: Ingredient[] }>('recipes');
        const todo = await recipes
            .find({ ingredients: { $elemMatch: { $or: [{ name: { $exists: false } }, { inventoryItemId: { $exists: true } }] } } })
            .toArray();

        const ids = [
            ...new Set(todo.flatMap((r) => (r.ingredients ?? []).map((i) => i.inventoryItemId).filter((id): id is string => !!id && ObjectId.isValid(id))))
        ];
        const items = await db
            .collection<{ _id: ObjectId; name: string }>('inventory')
            .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } }, { projection: { name: 1 } })
            .toArray();
        const names = new Map(items.map((i) => [i._id.toString(), i.name]));

        let changedRecipes = 0;
        let named = 0;
        let unlinked = 0;
        for (const recipe of todo) {
            let changed = false;
            const ingredients = (recipe.ingredients ?? []).map((ing) => {
                const out = { ...ing };
                const itemName = ing.inventoryItemId ? names.get(ing.inventoryItemId) : undefined;
                if (!out.name) {
                    out.name = itemName ?? 'Ingredient';
                    named++;
                    changed = true;
                }
                if (ing.inventoryItemId && itemName === undefined) {
                    delete out.inventoryItemId;
                    unlinked++;
                    changed = true;
                }
                return out;
            });
            if (!changed) continue;
            changedRecipes++;
            if (apply) await recipes.updateOne({ _id: recipe._id }, { $set: { ingredients } });
        }
        console.log(`Recipes checked: ${todo.length}, to update: ${changedRecipes}`);
        console.log(`Ingredients named: ${named}, links to deleted items dropped: ${unlinked}`);
        if (!apply && changedRecipes) console.log('Nothing written. Re-run with --apply to save.');
    } finally {
        await client.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
