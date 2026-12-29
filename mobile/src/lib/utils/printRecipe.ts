import { Capacitor } from '@capacitor/core';
import type { Recipe, RecipeIngredient } from '#lib/types/recipe.ts';
import { formatQuantity } from './quantity';
import { RecipePrint } from '#lib/native/recipePrint.ts';

// Web prints via a hidden iframe; native opens the OS print dialog (WebView print() is a no-op).
export interface PrintableRecipe {
	recipe: Recipe;
	scale: number;
	// Scaled amount + unit exactly as the recipe page shows it.
	amount: (ing: RecipeIngredient) => string;
	labels: { ingredients: string; instructions: string; servings: string };
	anchor?: { x: number; y: number; width: number; height: number };
}

function escape(s: string): string {
	return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function ingredientLines({ recipe, amount }: PrintableRecipe): string[] {
	// STO-155: the ingredient's own name and note.
	return recipe.ingredients.map((ing) => `${amount(ing)} ${ing.name}${ing.note ? ` · ${ing.note}` : ''}`.trim());
}

export function recipeHtml(p: PrintableRecipe): string {
	const { recipe, scale, labels } = p;
	const servings = recipe.servings ? `<p class="meta">${escape(labels.servings)}: ${formatQuantity(recipe.servings * scale)}</p>` : '';
	return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(recipe.title)}</title>
<style>
body{font-family:Georgia,'Times New Roman',serif;max-width:640px;margin:2rem auto;padding:0 1rem;color:#111;line-height:1.5}
h1{margin:0 0 .25rem}h2{font-size:1.1rem;border-bottom:1px solid #ccc;padding-bottom:.2rem;margin-top:1.5rem}
.meta{color:#555;margin:.2rem 0}ul,ol{padding-left:1.3rem}li{margin:.25rem 0}
@media print{body{margin:0}}
</style></head><body>
<h1>${escape(recipe.title)}</h1>
${recipe.description ? `<p class="meta">${escape(recipe.description)}</p>` : ''}
${servings}
<h2>${escape(labels.ingredients)}</h2>
<ul>${ingredientLines(p).map((l) => `<li>${escape(l)}</li>`).join('')}</ul>
<h2>${escape(labels.instructions)}</h2>
<ol>${recipe.instructions.map((s) => `<li>${escape(s)}</li>`).join('')}</ol>
</body></html>`;
}

export async function printRecipe(p: PrintableRecipe): Promise<void> {
	const html = recipeHtml(p);
	if (!Capacitor.isNativePlatform()) {
		const frame = document.createElement('iframe');
		frame.style.position = 'fixed';
		frame.style.width = '0';
		frame.style.height = '0';
		frame.style.border = '0';
		document.body.appendChild(frame);
		frame.srcdoc = html;
		await new Promise((resolve) => (frame.onload = resolve));
		frame.contentWindow?.print();
		setTimeout(() => frame.remove(), 1000);
		return;
	}
	await RecipePrint.print({ html, jobName: p.recipe.title, anchor: p.anchor });
}
