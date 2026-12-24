import type {ObjectId} from "mongodb";
import type { Unit } from  "./unit.js"

// STO-155: the ingredient owns its text; the inventory link is kept automatically and is
// absent for things you don't stock (water, other recipes) or after the item is deleted.
export interface RecipeIngredient {
    name: string;
    quantity: number;
    unit?: Unit;
    note?: string; // "finely chopped", "to taste"
    // Inventory item id as a hex string (never an ObjectId).
    inventoryItemId?: string;
}

export interface NutritionFacts {
    calories?: number;
    fat?: number;
    protein?: number;
    carbs?: number;
    [key: string]: number | undefined // to add micronutrients
}

export type DifficultyLevel = "easy" | "medium" | "hard";

export interface Recipe {
    _id: ObjectId;
    userId: string;
    title: string;
    description?: string;
    ingredients: RecipeIngredient[];
    instructions: string[];
    prepTimeMinutes?: number;
    cookTimeMinutes?: number;
    totalTimeMinutes?: number;
    servings?: number;
    tags?: string[];
    createdAt?: Date;
    updatedAt?: Date;
    author: string;
    nutrition: NutritionFacts[];
    difficulty: DifficultyLevel;
    // Suggestions ordering. rating null = cleared.
    favorite?: boolean;
    rating?: number | null;
    // Public link token; absent = private.
    shareToken?: string | null;
    photoId?: string | null;
    sourceUrl?: string; // import source
    householdId?: string | null; // shared with household members
    sharedBy?: string; // response-only: owner's username on others' recipes
}

export interface MissingIngredient {
    name: string;
    needed: number;
    unit?: string;
}

export type NewRecipe = Omit<Recipe, "_id" | "createdAt" | "updatedAt">;