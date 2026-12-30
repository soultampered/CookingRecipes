<script lang="ts">
	import { features } from '#lib/state/features.svelte.ts';
	import type { DifficultyLevel, NewRecipe, NutritionFacts, RecipeIngredient } from '#lib/types/recipe.ts';
	import type { Inventory } from '#lib/types/inventory.ts';
	import { UNITS } from '#lib/types/unit.ts';
	import { tick } from 'svelte';
	import { t, tRaw } from '#lib/i18n/index.svelte.ts';
	import { dragToReorder } from '#lib/utils/dragToReorder.svelte.ts';
	import EditModeToggle from '#lib/components/EditModeToggle.svelte';
	import PhotoPicker from '#lib/components/PhotoPicker.svelte';

	let {
		initial,
		inventoryItems,
		submitLabel,
		submitting,
		onSubmit,
		dirty = $bindable(false)
	}: {
		initial?: Partial<NewRecipe>;
		inventoryItems: Inventory[];
		submitLabel: string;
		submitting: boolean;
		onSubmit: (data: NewRecipe) => void;
		dirty?: boolean;
	} = $props();

	const initialTitle = initial?.title ?? '';
	const initialDescription = initial?.description ?? '';
	const initialAuthor = initial?.author ?? '';
	const initialDifficulty = initial?.difficulty ?? 'easy';
	const initialServings = initial?.servings ?? 4;
	const initialPrepTime = initial?.prepTimeMinutes;
	const initialCookTime = initial?.cookTimeMinutes;
	const initialTags = initial?.tags?.length ? [...initial.tags] : [];
	const initialInstructions = initial?.instructions?.length ? [...initial.instructions] : [''];
	// nutrition[0] = per serving; extras kept.
	const initialNutrition = {
		calories: initial?.nutrition?.[0]?.calories,
		protein: initial?.nutrition?.[0]?.protein,
		carbs: initial?.nutrition?.[0]?.carbs,
		fat: initial?.nutrition?.[0]?.fat
	};
	// Stable per-row ids for keyed reordering (drag AND the existing up/down buttons both need
	// this — a plain string[] keyed by index would make Svelte reuse/mismatch DOM nodes across
	// a reorder instead of animating them, and the drag composable needs a stable id to attach
	// its DOM refs/gesture state to per row) — never sent to the API, only `instructionTexts`
	// (below) is.
	function makeInstructionId() {
		return crypto.randomUUID();
	}
	// STO-155: free-text rows; the server links them to inventory on save. note is '' while
	// editing so an untouched form compares equal to its snapshot.
	type IngredientRow = Omit<RecipeIngredient, 'note'> & { note: string };
	const blankIngredient = (): IngredientRow => ({ name: '', quantity: 1, unit: 'pcs', note: '' });
	const initialIngredients: IngredientRow[] = initial?.ingredients?.length
		? initial.ingredients.map((i) => ({ ...i, note: i.note ?? '' }))
		: [blankIngredient()];
	let initialSnapshot = $state(JSON.stringify({
		title: initialTitle,
		description: initialDescription,
		author: initialAuthor,
		difficulty: initialDifficulty,
		servings: initialServings,
		prepTimeMinutes: initialPrepTime,
		cookTimeMinutes: initialCookTime,
		instructions: initialInstructions,
		ingredients: initialIngredients,
		tags: initialTags,
		nutrition: initialNutrition,
		photoId: initial?.photoId ?? null
	}));

	// STO-154/155: the import summary deleted this item; the server kept its lines as text.
	// Follow that here without it counting as an unsaved edit.
	export function unlinkIngredientsFor(inventoryItemId: string) {
		const unlink = (i: IngredientRow) => {
			if (i.inventoryItemId !== inventoryItemId) return i;
			const { inventoryItemId: _, ...rest } = i;
			return rest;
		};
		ingredients = ingredients.map(unlink);
		const base = JSON.parse(initialSnapshot);
		base.ingredients = base.ingredients.map(unlink);
		initialSnapshot = JSON.stringify(base);
	}

	let title = $state(initialTitle);
	let description = $state(initialDescription);
	let author = $state(initialAuthor);
	let difficulty = $state<DifficultyLevel>(initialDifficulty);
	let servings = $state(initialServings);
	let prepTimeMinutes = $state(initialPrepTime);
	let cookTimeMinutes = $state(initialCookTime);
	let tags = $state<string[]>(initialTags);
	let tagDraft = $state('');
	let instructionRows = $state(initialInstructions.map((text) => ({ id: makeInstructionId(), text })));
	let ingredients = $state<IngredientRow[]>(initialIngredients);
	let nutrition = $state({ ...initialNutrition });
	let photoId = $state<string | null>(initial?.photoId ?? null);

	function nutritionPayload(): NutritionFacts[] {
		const perServing: NutritionFacts = { ...(initial?.nutrition?.[0] ?? {}) };
		for (const key of ['calories', 'protein', 'carbs', 'fat'] as const) {
			const value = nutrition[key];
			if (typeof value === 'number' && Number.isFinite(value) && value >= 0) perServing[key] = value;
			else delete perServing[key];
		}
		const rest = initial?.nutrition?.slice(1) ?? [];
		return Object.keys(perServing).length || rest.length ? [perServing, ...rest] : [];
	}

	// Every other field/function below keeps referring to `instructions` as a plain string[],
	// same as before — only the mutation functions (add/remove/move/reorder) and the template's
	// {#each} need to know about the row ids underneath.
	let instructions = $derived(instructionRows.map((row) => row.text));

	$effect(() => {
		dirty =
			JSON.stringify({
				title,
				description,
				author,
				difficulty,
				servings,
				prepTimeMinutes,
				cookTimeMinutes,
				instructions,
				ingredients,
				tags,
				nutrition,
				photoId
			}) !== initialSnapshot;
	});

	function addTag() {
		const raw = tagDraft.trim();
		tagDraft = '';
		if (!raw) return;
		const existing = new Set(tags.map((t) => t.toLowerCase()));
		for (const part of raw.split(',')) {
			const tag = part.trim();
			if (tag && !existing.has(tag.toLowerCase())) {
				tags = [...tags, tag];
				existing.add(tag.toLowerCase());
			}
		}
	}

	function removeTag(index: number) {
		tags = tags.filter((_, i) => i !== index);
	}

	function handleTagKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' || e.key === ',') {
			e.preventDefault();
			addTag();
		} else if (e.key === 'Backspace' && tagDraft === '' && tags.length > 0) {
			removeTag(tags.length - 1);
		}
	}

	const instructionDrag = dragToReorder();
	// Steps drag only in Edit mode (textareas go read-only).
	let reorderingSteps = $state(false);

	function reorderInstructions(fromIndex: number, toIndex: number) {
		const copy = [...instructionRows];
		const [moved] = copy.splice(fromIndex, 1);
		copy.splice(toIndex, 0, moved);
		instructionRows = copy;
	}

	// New rows get focus; the layout's reveal scrolls them above the keyboard (STO-151).
	let ingredientList = $state<HTMLElement>();

	async function addIngredient() {
		ingredients.push(blankIngredient());
		await tick();
		ingredientList?.querySelector<HTMLElement>('.ingredient:last-child .ingredient-name')?.focus();
	}

	// A renamed row is a different ingredient: let the server link it afresh. Mutated in
	// place so the row's other bindings keep pointing at the same object.
	function renameIngredient(index: number, name: string) {
		const row = ingredients[index];
		row.name = name;
		delete row.inventoryItemId;
	}

	// Typing suggests your inventory names (any pantry), deduplicated.
	let suggestions = $derived([...new Set(inventoryItems.map((i) => i.name))].sort((a, b) => a.localeCompare(b)));
	const suggestionsId = `ingredient-names-${crypto.randomUUID()}`;

	function removeIngredient(index: number) {
		ingredients = ingredients.filter((_, i) => i !== index);
	}

	async function addInstruction() {
		const id = makeInstructionId();
		instructionRows.push({ id, text: '' });
		await tick();
		document.querySelector<HTMLTextAreaElement>(`textarea[data-step-id="${id}"]`)?.focus();
	}

	function removeInstruction(index: number) {
		instructionRows = instructionRows.filter((_, i) => i !== index);
	}

	function registerInstructionRef(id: string) {
		return (node: HTMLElement) => {
			instructionDrag.registerRef(id, node);
			return () => instructionDrag.registerRef(id, null);
		};
	}

	let errors = $state<{ title?: string; author?: string; servings?: string; instructions?: string }>(
		{}
	);

	function validate(): boolean {
		const next: typeof errors = {};
		if (!title.trim()) next.title = t('recipeForm.titleRequired');
		if (!author.trim()) next.author = t('recipeForm.authorRequired');
		if (!servings || servings < 1) next.servings = t('recipeForm.servingsRequired');
		if (!instructions.some((line) => line.trim().length > 0)) {
			next.instructions = t('recipeForm.instructionsRequired');
		}
		errors = next;
		return Object.keys(next).length === 0;
	}

	function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!validate()) return;
		addTag();
		onSubmit({
			title,
			description: description || undefined,
			author,
			difficulty,
			servings,
			prepTimeMinutes,
			cookTimeMinutes,
			totalTimeMinutes:
				(prepTimeMinutes ?? 0) + (cookTimeMinutes ?? 0) || undefined,
			// Blank rows are dropped, like blank steps.
			ingredients: ingredients
				.filter((i) => i.name.trim())
				.map(({ note, ...i }) => ({ ...i, name: i.name.trim(), ...(note.trim() ? { note: note.trim() } : {}) })),
			instructions: instructions.filter((line) => line.trim().length > 0),
			tags: tags.length ? tags : undefined,
			nutrition: nutritionPayload(),
			photoId
		});
	}
</script>

<form onsubmit={handleSubmit} novalidate>
	<label>
		{t('recipeForm.title')}
		<input
			type="text"
			bind:value={title}
			class={{ invalid: !!errors.title }}
			aria-invalid={!!errors.title}
		/>
		{#if errors.title}<p class="field-error">{errors.title}</p>{/if}
	</label>

	{#if features.has('photos')}
		<PhotoPicker bind:value={photoId} alt={t('photo.alt', { name: title })} />
	{/if}

	<label>
		{t('recipeForm.description')}
		<textarea bind:value={description} rows="2"></textarea>
	</label>

	<label>
		{t('recipeForm.author')}
		<input
			type="text"
			bind:value={author}
			class={{ invalid: !!errors.author }}
			aria-invalid={!!errors.author}
		/>
		{#if errors.author}<p class="field-error">{errors.author}</p>{/if}
	</label>

	<div class="field-label">{t('recipeForm.difficulty')}</div>
	<div class="chiprow">
		{#each ['easy', 'medium', 'hard'] as const as level}
			<button
				type="button"
				class={['chip', { active: difficulty === level }]}
				onclick={() => (difficulty = level)}
			>
				{tRaw('difficulty', level)}
			</button>
		{/each}
	</div>

	<div class="field-label">{t('recipeForm.tags')}</div>
	<div class="tag-input-row">
		{#each tags as tag, index}
			<span class="tag-chip">
				{tag}
				<button
					type="button"
					class="tag-remove"
					onclick={() => removeTag(index)}
					aria-label={t('recipeForm.removeTagAriaLabel', { tag })}
				>
					×
				</button>
			</span>
		{/each}
		<input
			type="text"
			class="tag-draft-input"
			placeholder={t('recipeForm.tagsPlaceholder')}
			bind:value={tagDraft}
			onkeydown={handleTagKeydown}
			onblur={addTag}
		/>
	</div>

	<div class="row">
		<label>
			{t('recipeForm.servings')}
			<input
				type="number"
				inputmode="numeric"
				min="1"
				bind:value={servings}
				class={{ invalid: !!errors.servings }}
				aria-invalid={!!errors.servings}
			/>
			{#if errors.servings}<p class="field-error">{errors.servings}</p>{/if}
		</label>
		<label>
			{t('recipeForm.prepMinutes')}
			<input type="number" inputmode="numeric" min="0" bind:value={prepTimeMinutes} />
		</label>
		<label>
			{t('recipeForm.cookMinutes')}
			<input type="number" inputmode="numeric" min="0" bind:value={cookTimeMinutes} />
		</label>
	</div>

	{#if features.has('nutrition')}
		<div class="field-label">{t('recipeForm.nutritionPerServing')}</div>
		<div class="row nutrition-row">
			{#each ['calories', 'protein', 'carbs', 'fat'] as const as key (key)}
				<label>
					{t(`nutrition.${key}`)}
					<input type="number" inputmode="decimal" min="0" step="any" bind:value={nutrition[key]} />
				</label>
			{/each}
		</div>
	{/if}

	<div class="field-label">{t('recipeForm.ingredients')}</div>
	<datalist id={suggestionsId}>
		{#each suggestions as name (name)}<option value={name}></option>{/each}
	</datalist>
	<div class="ingredient-list" bind:this={ingredientList}>
	{#each ingredients as ingredient, index}
		<div class="ingredient">
			<div class="ingredient-row">
				<input
					class="ingredient-name"
					type="text"
					maxlength="200"
					list={suggestionsId}
					placeholder={t('recipeForm.ingredientName')}
					aria-label={t('recipeForm.ingredientName')}
					value={ingredient.name}
					oninput={(e) => renameIngredient(index, e.currentTarget.value)}
				/>
				<input
					type="number"
					inputmode="decimal"
					min="0"
					step="any"
					aria-label={t('recipeForm.ingredientQuantity')}
					bind:value={ingredient.quantity}
				/>
				<select bind:value={ingredient.unit} aria-label={t('recipeForm.ingredientUnit')}>
					{#each UNITS as unit}
						<option value={unit}>{tRaw('unit', unit)}</option>
					{/each}
				</select>
				<button
					type="button"
					class="remove"
					onclick={() => removeIngredient(index)}
					aria-label={t('recipeForm.removeIngredientAriaLabel', { name: ingredient.name })}
				>
					×
				</button>
			</div>
			<input
				class="ingredient-note"
				type="text"
				maxlength="200"
				placeholder={t('recipeForm.ingredientNote')}
				aria-label={t('recipeForm.ingredientNote')}
				bind:value={ingredient.note}
			/>
		</div>
	{/each}
	</div>
	<button type="button" class="link" onclick={addIngredient}>
		{t('recipeForm.addIngredient')}
	</button>

	<div class="field-head">
		<div class="field-label">{t('recipeForm.instructions')}</div>
		{#if instructionRows.length > 1}
			<EditModeToggle
				editing={reorderingSteps}
				onToggle={() => {
					reorderingSteps = !reorderingSteps;
					instructionDrag.cancel();
				}}
			/>
		{/if}
	</div>
	{#if errors.instructions}<p class="field-error">{errors.instructions}</p>{/if}
	{#each instructionRows as row, index (row.id)}
		<div
			class={['instruction-row', { editing: reorderingSteps, dragging: instructionDrag.isDragging(row.id), reorderable: reorderingSteps }]}
			{@attach registerInstructionRef(row.id)}
			style:transform={`translateY(${instructionDrag.offsetFor(
				row.id,
				instructionRows.map((r) => r.id)
			)}px)`}
			style:touch-action={instructionDrag.isDragging(row.id) ? 'none' : 'auto'}
			onpointerdown={(e) =>
				reorderingSteps &&
				instructionDrag.onPointerDown(
					e,
					row.id,
					instructionRows.map((r) => r.id)
				)}
			onpointermove={(e) =>
				instructionDrag.onPointerMove(
					e,
					row.id,
					instructionRows.map((r) => r.id)
				)}
			onpointerup={() => instructionDrag.onPointerUp(row.id, reorderInstructions)}
			onpointercancel={() => instructionDrag.cancel()}
		>
			<span class="step">{index + 1}.</span>
			<textarea bind:value={row.text} rows="2" readonly={reorderingSteps} data-step-id={row.id}></textarea>
			<button
				type="button"
				class="remove"
				disabled={reorderingSteps}
				onclick={() => removeInstruction(index)}
				aria-label={t('recipeForm.removeStepAriaLabel', { step: index + 1 })}
			>
				×
			</button>
		</div>
	{/each}
	<button type="button" class="link" onclick={addInstruction}>{t('recipeForm.addStep')}</button>

	<button type="submit" class="primary" disabled={submitting}>
		{submitting ? t('common.saving') : submitLabel}
	</button>
</form>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.85rem;
	}
	input,
	textarea,
	select {
		padding: 0.55rem 0.65rem;
		border: 1px solid var(--line);
		border-radius: 8px;
		font-family: inherit;
		background: var(--paper-raised);
		color: var(--ink);
	}
	.row {
		display: flex;
		gap: 0.6rem;
	}
	.nutrition-row {
		flex-wrap: wrap;
	}
	.nutrition-row label {
		flex: 1 1 40%;
	}
	.row label {
		flex: 1;
		min-width: 0;
	}
	input.invalid {
		border-color: var(--bad);
	}
	.field-error {
		color: var(--bad);
		font-size: 0.78rem;
		margin: 0.15rem 0 0;
	}
	.field-label {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--ink-soft);
		margin-top: 0.3rem;
	}
	.chiprow {
		display: flex;
		gap: 0.4rem;
	}
	.chip {
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 0.35rem 0.8rem;
		font-size: 0.8rem;
		background: var(--paper-raised);
		color: var(--ink);
		cursor: pointer;
		text-transform: capitalize;
	}
	.chip.active {
		background: var(--ink);
		color: var(--paper-raised);
		border-color: var(--ink);
	}
	.tag-input-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		border: 1px solid var(--line);
		border-radius: 8px;
		padding: 0.4rem 0.5rem;
		background: var(--paper-raised);
	}
	.tag-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		border-radius: 999px;
		padding: 0.25rem 0.4rem 0.25rem 0.7rem;
		font-size: 0.8rem;
		background: var(--accent-soft);
		color: var(--accent);
	}
	.tag-remove {
		border: none;
		background: none;
		color: inherit;
		font-size: 0.9rem;
		line-height: 1;
		cursor: pointer;
		padding: 0;
	}
	.tag-draft-input {
		flex: 1;
		min-width: 6rem;
		border: none;
		padding: 0.25rem 0;
		background: none;
	}
	.ingredient-row,
	.instruction-row {
		display: flex;
		gap: 0.4rem;
		align-items: center;
	}
	.instruction-row {
		position: relative;
		background: var(--paper);
		border-radius: 8px;
		transition: transform 0.2s ease;
	}
	.instruction-row.editing textarea {
		pointer-events: none;
		/* dragToReorder assumes equal rows: back to a fixed two lines while reordering. */
		field-sizing: fixed;
	}
	.instruction-row.editing {
		cursor: grab;
	}
	.field-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem;
	}
	.instruction-row.dragging {
		z-index: 10;
		background: var(--paper-raised);
		box-shadow: 0 6px 16px -4px rgba(0, 0, 0, 0.35);
		transition: none;
		cursor: grabbing;
	}
	.instruction-row:active {
		opacity: 0.85;
	}
	.ingredient {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}
	.ingredient-row .ingredient-name {
		flex: 2;
		min-width: 0;
	}
	.ingredient-note {
		color: var(--ink-soft);
	}
	.ingredient-row input[type='number'] {
		flex: 1;
		min-width: 0;
	}
	.ingredient-row select:last-of-type {
		flex: 1;
		min-width: 0;
	}
	.ingredient-list {
		display: contents;
	}
	.instruction-row textarea {
		flex: 1;
		min-width: 0;
		/* Grow with the step instead of scrolling inside two rows. */
		field-sizing: content;
		min-height: calc(2lh + 1.1rem + 2px);
	}
	.step {
		font-size: 0.8rem;
		color: var(--ink-soft);
		flex: 0 0 auto;
		/* STO-114: only non-interactive grab area left in the row — real touch target. */
		min-width: 2.2rem;
		min-height: 2.2rem;
		display: flex;
		align-items: center;
	}
	.remove {
		border: none;
		background: none;
		color: var(--bad);
		font-size: 1.1rem;
		cursor: pointer;
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 2.2rem;
		min-height: 2.2rem;
	}
	.link {
		align-self: flex-start;
		border: none;
		background: none;
		color: var(--accent);
		font-size: 0.85rem;
		cursor: pointer;
		padding: 0;
	}
	.hint {
		font-size: 0.8rem;
		color: var(--ink-soft);
	}
	.primary {
		margin-top: 0.5rem;
		padding: 0.75rem;
		border-radius: 8px;
		border: none;
		background: var(--accent);
		color: var(--paper-raised);
		font-weight: 600;
		cursor: pointer;
	}
</style>
