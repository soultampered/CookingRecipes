import crypto from "crypto";
import { recipeModel } from "../models/recipe.model.js";
import { inventoryModel } from "../models/inventory.model.js";
import { recipeIngredientLinkService } from "./recipeIngredientLink.service.js";
import type { Recipe } from "../types/recipe.js";

// The public view never exposes userId, inventory ids or stock.
export interface PublicRecipe {
    title: string;
    description?: string;
    author: string;
    servings?: number;
    prepTimeMinutes?: number;
    cookTimeMinutes?: number;
    totalTimeMinutes?: number;
    difficulty: Recipe["difficulty"];
    tags?: string[];
    ingredients: { name: string; quantity: number; unit?: string; note?: string }[];
    instructions: string[];
    nutritionPerServing?: Recipe["nutrition"][number];
    photoUrl?: string; // relative to the API origin
}

export const recipeShareService = {
    async enable(recipe: Recipe): Promise<string> {
        if (recipe.shareToken) return recipe.shareToken;
        const token = crypto.randomBytes(18).toString("base64url");
        await recipeModel.update(recipe._id.toString(), { shareToken: token });
        return token;
    },

    async disable(recipe: Recipe): Promise<void> {
        await recipeModel.update(recipe._id.toString(), { shareToken: null });
    },

    async getPublic(token: string): Promise<PublicRecipe | null> {
        const found = await recipeModel.findByShareToken(token);
        if (!found) return null;
        // STO-155: names are the recipe's own; items only fill a missing unit.
        const [recipe] = await recipeIngredientLinkService.withNames([found]);
        const ids = [...new Set(recipe.ingredients.filter((i) => !i.unit && i.inventoryItemId).map((i) => i.inventoryItemId!))].filter((id) =>
            /^[0-9a-f]{24}$/i.test(id)
        );
        const units = new Map((ids.length ? await inventoryModel.findByIds(ids) : []).map((i) => [i._id.toString(), i.unit]));
        return {
            title: recipe.title,
            description: recipe.description,
            author: recipe.author,
            servings: recipe.servings,
            prepTimeMinutes: recipe.prepTimeMinutes,
            cookTimeMinutes: recipe.cookTimeMinutes,
            totalTimeMinutes: recipe.totalTimeMinutes,
            difficulty: recipe.difficulty,
            tags: recipe.tags,
            ingredients: recipe.ingredients.map((i) => ({
                name: i.name,
                quantity: i.quantity,
                unit: i.unit ?? (i.inventoryItemId ? units.get(i.inventoryItemId) : undefined),
                ...(i.note ? { note: i.note } : {})
            })),
            instructions: recipe.instructions,
            nutritionPerServing: recipe.nutrition?.[0],
            photoUrl: recipe.photoId ? `/photos/${recipe.photoId}` : undefined
        };
    }
};
