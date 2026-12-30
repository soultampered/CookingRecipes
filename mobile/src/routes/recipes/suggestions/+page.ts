import { getSuggestions } from '#lib/api/recipes.ts';

export const load = async () => {
	return { recipes: await getSuggestions() };
};
