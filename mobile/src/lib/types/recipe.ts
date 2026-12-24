// Mirrors src/types/recipe.ts (ObjectId/Date fields become string over the wire)
import type { Unit } from './unit';

// STO-155: the ingredient owns its text; the inventory link is optional (absent for water,
// other recipes, or after the item is deleted) and kept by the server.
export interface RecipeIngredient {
	name: string;
	quantity: number;
	unit?: Unit;
	note?: string;
	inventoryItemId?: string;
}

export interface NutritionFacts {
	calories?: number;
	fat?: number;
	protein?: number;
	carbs?: number;
	[key: string]: number | undefined;
}

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export interface Recipe {
	_id: string;
	userId?: string;
	title: string;
	description?: string;
	ingredients: RecipeIngredient[];
	instructions: string[];
	prepTimeMinutes?: number;
	cookTimeMinutes?: number;
	totalTimeMinutes?: number;
	servings?: number;
	tags?: string[];
	createdAt?: string;
	updatedAt?: string;
	author: string;
	nutrition: NutritionFacts[];
	difficulty: DifficultyLevel;
	favorite?: boolean;
	rating?: number | null;
	shareToken?: string | null;
	photoId?: string | null;
	sourceUrl?: string;
	householdId?: string | null;
	sharedBy?: string;
	ingredientNames?: Record<string, string>; // shared recipes only; pre-STO-155 builds
}

export type NewRecipe = Omit<Recipe, '_id' | 'createdAt' | 'updatedAt'>;

export interface MissingIngredient {
	name: string;
	needed: number;
	unit?: string;
}
