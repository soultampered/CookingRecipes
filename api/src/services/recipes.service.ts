import { ObjectId } from 'mongodb';
import { recipeModel } from '../models/index.js';
import { recipeRevisionModel } from '../models/recipeRevision.model.js';
import { recipeCollectionModel } from '../models/recipeCollection.model.js';
import { mealPlanModel } from '../models/mealPlan.model.js';
import { userModel } from '../models/user.model.js';
import { accessService } from './access.service.js';
import { recipeIngredientLinkService } from './recipeIngredientLink.service.js';
import type { Recipe, NewRecipe } from '../types/recipe.js';
import { REVISION_FIELDS, type RecipeSnapshot, type RevisionField } from '../types/recipeRevision.js';

// Absent fields stay absent (an undefined would be stored as null).
function snapshot(recipe: Recipe): RecipeSnapshot {
    const out: Partial<RecipeSnapshot> = {};
    for (const f of REVISION_FIELDS) if (recipe[f] != null) (out as Record<string, unknown>)[f] = recipe[f];
    return out as RecipeSnapshot;
}

const MAX_REVISIONS = 50;

function changedFields(before: Recipe, patch: Partial<Recipe>): RevisionField[] {
    return REVISION_FIELDS.filter((f) => f in patch && JSON.stringify(patch[f]) !== JSON.stringify(before[f]));
}

export const recipeService = {
    async getAllRecipes(userId: string) {
        return recipeModel.findAll(userId);
    },

    // Own + household-shared; others' tagged with sharedBy.
    async getAccessibleRecipes(userId: string): Promise<Recipe[]> {
        const recipes = await recipeModel.findAccessible(userId, await accessService.householdIdsFor(userId));
        const names = new Map<string, string>();
        for (const ownerId of new Set(recipes.filter((r) => r.userId !== userId).map((r) => r.userId))) {
            names.set(ownerId, (await userModel.findById(ownerId).catch(() => null))?.username ?? 'a member');
        }
        const named = await recipeIngredientLinkService.withNames(recipes);
        return named.map((r) => (r.userId === userId ? r : { ...r, sharedBy: names.get(r.userId) }));
    },

    async getRecipeById(id: string) {
        const recipe = await recipeModel.findById(id);
        if (!recipe) throw new Error('NOT_FOUND');
        return (await recipeIngredientLinkService.withNames([recipe]))[0];
    },

    async createRecipe(recipe: NewRecipe) {
        const newRecipe = await recipeModel.create(recipe);
        if (!newRecipe) throw new Error('Recipe not created');
        return newRecipe;
    },

    // Snapshots the pre-edit recipe when content changes.
    async updateRecipe(id: string, data: Partial<Recipe>, editNote?: string) {
        const before = await recipeModel.findById(id);
        const changed = changedFields(before, data);
        const updated = await recipeModel.update(id, data);
        if (!updated) throw new Error('Recipe not updated');
        if (changed.length) {
            await recipeRevisionModel.create({
                recipeId: id,
                userId: before.userId,
                before: snapshot(before),
                changed,
                note: editNote?.trim() || undefined,
                editedAt: new Date()
            });
            await recipeRevisionModel.pruneOlderThanNewest(id, MAX_REVISIONS);
        }
        return updated;
    },

    async listRevisions(id: string) {
        return recipeRevisionModel.findByRecipeId(id);
    },

    async restoreRevision(id: string, revisionId: string) {
        if (!ObjectId.isValid(revisionId)) throw new Error('NOT_FOUND');
        const revision = await recipeRevisionModel.findById(revisionId);
        if (!revision || revision.recipeId !== id) throw new Error('NOT_FOUND');
        const restoredFrom = revision.editedAt.toISOString().slice(0, 10);
        // Old snapshots stored missing fields as null: skip those, and clear fields the snapshot lacked.
        const data = Object.fromEntries(Object.entries(revision.before).filter(([, v]) => v != null)) as Partial<Recipe>;
        // Pre-STO-155 snapshots have no ingredient names.
        if (data.ingredients) data.ingredients = (await recipeIngredientLinkService.withNames([{ ingredients: data.ingredients }]))[0].ingredients;
        const updated = await this.updateRecipe(id, data, `Restored version from ${restoredFrom}`);
        const absent = REVISION_FIELDS.filter((f) => !(f in data) && updated[f] != null);
        return absent.length ? recipeModel.unsetFields(id, absent) : updated;
    },

    async deleteRecipe(id: string) {
        const deleted = await recipeModel.delete(id);
        if (!deleted) throw new Error('Could not delete recipe');
        await recipeRevisionModel.deleteByRecipeId(id);
        await recipeCollectionModel.pullRecipeEverywhere(id);
        await mealPlanModel.deleteByRecipeId(id);
        return true;
    },
};
