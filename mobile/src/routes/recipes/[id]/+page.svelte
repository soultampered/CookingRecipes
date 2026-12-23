<script lang="ts">
	import { writes } from '$lib/state/writes.svelte';
	import { goto, invalidate } from '$app/navigation';
	import { deleteRecipe, updateRecipe, type PrepareResult } from '$lib/api/recipes';
	import { onMount } from 'svelte';
	import { session } from '$lib/state/session.svelte';
	import { activePantry } from '$lib/state/activePantry.svelte';
	import { adjustInventory, deleteInventoryItem } from '$lib/api/inventory';
	import { deletePreparation } from '$lib/api/nutrition';
	import PrepareSheet from '$lib/components/PrepareSheet.svelte';
	import { prepareRecipe } from '$lib/api/recipes';
	import { features } from '$lib/state/features.svelte';
	import RecipeRating from '$lib/components/RecipeRating.svelte';
	import { printOrShareRecipe } from '$lib/utils/printRecipe';
	import { photoUrl } from '$lib/api/client';
	import CollectionPicker from '$lib/components/CollectionPicker.svelte';
	import ShareLinkSheet from '$lib/components/ShareLinkSheet.svelte';
	import PlanRecipeSheet from '$lib/components/PlanRecipeSheet.svelte';
	import { formatApprox, formatQuantity, tidyUnit } from '$lib/utils/quantity';
	import { convert, toSystem, type UnitSystem } from '$lib/utils/unitConversion';
	import { unitSystem } from '$lib/state/unitSystem.svelte';
	import type { RecipeIngredient } from '$lib/types/recipe';

	const UNIT_SYSTEMS: UnitSystem[] = ['original', 'metric', 'imperial'];

	// Display-only conversion of the scaled amount. Number and unit render in separate
	// columns so scaling only changes the number (STO-150).
	function displayAmount(ing: RecipeIngredient): { amount: string; unit: string } {
		const quantity = ing.quantity * scale;
		if (!ing.unit) return { amount: formatQuantity(quantity), unit: '' };
		const shown = toSystem(quantity, ing.unit, features.has('unitToggle') ? unitSystem.current : 'original');
		if (shown.unit !== ing.unit) return { amount: formatApprox(shown.quantity), unit: tRaw('unit', shown.unit) };
		const tidy = tidyUnit(shown.quantity, shown.unit);
		return { amount: formatQuantity(tidy.quantity), unit: tRaw('unit', tidy.unit) };
	}
	import { listShoppingLists, addItem } from '$lib/api/shoppingLists';
	import { ApiError } from '$lib/api/client';
	import { toast } from '$lib/state/toast.svelte';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import StepTimer from '$lib/components/StepTimer.svelte';
	import { parseDurationSeconds } from '$lib/utils/parseDuration';
	import { t, tRaw } from '$lib/i18n/index.svelte';
	import { recipeOrder } from '$lib/state/recipeOrder.svelte';
	import type { MissingIngredient } from '$lib/types/recipe';
	import { findSubstitution } from '$lib/data/substitutions';
	import type { ShoppingList } from '$lib/types/shoppingList';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// STO-72: sequential browsing follows the same order as the recipes list (custom drag
	// order via recipeOrder, natural order otherwise) — it deliberately doesn't try to
	// preserve whatever search/tag filter was active on the list screen the user tapped in
	// from, since that state isn't passed through navigation.
	let orderedIds = $derived(recipeOrder.apply(data.allRecipes).map((r) => r._id));
	let currentIndex = $derived(orderedIds.indexOf(data.recipe._id));
	let prevId = $derived(currentIndex > 0 ? orderedIds[currentIndex - 1] : null);
	let nextId = $derived(
		currentIndex >= 0 && currentIndex < orderedIds.length - 1 ? orderedIds[currentIndex + 1] : null
	);

	let swipeStartX = 0;
	let swipeStartY = 0;

	function onSwipeStart(e: PointerEvent) {
		swipeStartX = e.clientX;
		swipeStartY = e.clientY;
	}

	function onSwipeEnd(e: PointerEvent) {
		const dx = e.clientX - swipeStartX;
		const dy = e.clientY - swipeStartY;
		if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
		if (dx < 0 && nextId) goto(`/recipes/${nextId}`);
		else if (dx > 0 && prevId) goto(`/recipes/${prevId}`);
	}

	let deleting = $state(false);
	let confirmingDelete = $state(false);

	// View-time scaling: by serving if set, else ×0.5.
	let baseServings = $derived(data.recipe.servings ?? null);
	let targetServings = $state(data.recipe.servings ?? 1);
	let multiplier = $state(1);
	let scale = $derived(!features.has('saferPrepare') ? 1 : baseServings ? targetServings / baseServings : multiplier);
	$effect(() => {
		// Reset when swiping to another recipe.
		data.recipe._id;
		targetServings = data.recipe.servings ?? 1;
		multiplier = 1;
	});

	function stepScale(direction: 1 | -1) {
		if (baseServings) targetServings = Math.max(1, targetServings + direction);
		else multiplier = Math.max(0.5, multiplier + direction * 0.5);
	}

	function scaled(quantity: number) {
		return quantity * scale;
	}

	// Shortages against the scaled amounts, in the stock unit when convertible.
	function shortBy(ing: RecipeIngredient): number {
		const stock = data.inventory[ing.inventoryItemId];
		const need = scaled(ing.quantity);
		const needInStockUnit = ing.unit && stock ? (convert(need, ing.unit, stock.unit) ?? need) : need;
		return needInStockUnit - (stock?.quantity ?? 0);
	}

	let missing = $derived<MissingIngredient[]>(
		data.recipe.ingredients.flatMap((ing): MissingIngredient[] => {
			const short = shortBy(ing);
			if (short <= 0) return [];
			const unit = data.inventory[ing.inventoryItemId]?.unit ?? ing.unit;
			return [{ name: inventoryName(ing.inventoryItemId), needed: Math.round(short * 100) / 100, unit }];
		})
	);

	let showPrepareSheet = $state(false);

	// Members can view/prepare/plan; only the owner edits.
	let isOwner = $derived(!data.recipe.userId || data.recipe.userId === session.user?._id);
	// Shared recipes may use the owner's own kitchen; Prepare only if every ingredient is reachable.
	let canPrepare = $derived(isOwner || data.recipe.ingredients.every((ing) => !!data.inventory[ing.inventoryItemId]));
	let sharedBy = $derived(data.allRecipes.find((r) => r._id === data.recipe._id)?.sharedBy);
	onMount(() => {
		activePantry.refresh();
	});

	async function setHousehold(value: string) {
		try {
			await updateRecipe(data.recipe._id, { householdId: value || null });
			await invalidate(`app:recipe:${data.recipe._id}`);
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('households.error'));
		}
	}
	let showCollections = $state(false);
	let showShare = $state(false);
	let showPlan = $state(false);

	// Before saferPrepare (2.4), Prepare is one tap for the whole recipe.
	let quickPreparing = $state(false);
	async function startPrepare() {
		if (features.has('saferPrepare')) {
			showPrepareSheet = true;
			return;
		}
		quickPreparing = true;
		try {
			await onPrepared(await prepareRecipe(data.recipe._id));
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('recipeDetail.errorPrepare'));
		} finally {
			quickPreparing = false;
		}
	}

	async function handlePrint() {
		try {
			await printOrShareRecipe({
				recipe: data.recipe,
				names: data.inventoryNames,
				scale,
				unitLabel: (unit) => tRaw('unit', unit),
				labels: {
					ingredients: t('recipeDetail.ingredients'),
					instructions: t('recipeDetail.instructions'),
					servings: t('recipeDetail.servings')
				}
			});
		} catch (err) {
			// Dismissing the share sheet rejects too; only show real failures.
			if (!/cancel/i.test(String((err as Error)?.message))) toast.push(t('recipeDetail.errorPrint'));
		}
	}

	async function onPrepared(result: PrepareResult) {
		showPrepareSheet = false;
		await invalidate(`app:recipe:${data.recipe._id}`);
		const undo = result.adjustments.map((a) => ({ id: a.id, amount: -a.amount }));
		// One id per prepare, so Undo can't add stock twice.
		const undoId = crypto.randomUUID();
		const leftoverId = result.leftover?._id;
		const preparedKey = result.leftoverFailed
			? 'recipeDetail.preparedLeftoverFailed'
			: leftoverId
				? 'recipeDetail.preparedWithLeftover'
				: 'recipeDetail.prepared';
		toast.push(t(preparedKey), 'info', {
			label: t('recipeDetail.undo'),
			run: async () => {
				try {
					if (undo.length) await adjustInventory(undo, undoId);
					if (leftoverId) await deleteInventoryItem(leftoverId);
					if (result.preparationId) await deletePreparation(result.preparationId).catch(() => {});
					toast.push(t('recipeDetail.undone'), 'info');
					await invalidate(`app:recipe:${data.recipe._id}`);
				} catch (err) {
					toast.push(err instanceof ApiError ? err.message : t('recipeDetail.errorUndo'));
				}
			}
		});
	}

	let addingMissingToList = $state(false);
	let shoppingLists = $state<ShoppingList[] | null>(null);
	let loadingLists = $state(false);
	let addingListId = $state<string | null>(null);

	async function openAddMissingToList() {
		addingMissingToList = true;
		if (!shoppingLists) {
			loadingLists = true;
			try {
				shoppingLists = await listShoppingLists();
			} catch (err) {
				toast.push(err instanceof ApiError ? err.message : t('recipeDetail.errorLoadLists'));
				addingMissingToList = false;
			} finally {
				loadingLists = false;
			}
		}
	}

	async function addMissingToList(listId: string) {
		if (!missing) return;
		addingListId = listId;
		try {
			await Promise.all(
				missing.map((item) => addItem(listId, { name: item.name, quantity: item.needed }))
			);
			toast.push(t('recipeDetail.addedMissingToList'), 'info');
			addingMissingToList = false;
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('recipeDetail.errorAddToList'));
		} finally {
			addingListId = null;
		}
	}

	// STO-65: "have I gathered this from my kitchen for this recipe" — a per-visit cooking
	// aid, deliberately not persisted or tied to the shopping-list checked concept at all.
	let gathered = $state<Set<number>>(new Set());

	function toggleGathered(index: number) {
		const next = new Set(gathered);
		if (next.has(index)) next.delete(index);
		else next.add(index);
		gathered = next;
	}

	let instructionSteps = $derived(
		data.recipe.instructions.map((text) => ({ text, duration: parseDurationSeconds(text) }))
	);

	function inventoryName(id: string) {
		return data.inventoryNames[id] ?? t('recipeDetail.unknownIngredient');
	}


	async function confirmDelete() {
		deleting = true;
		try {
			await deleteRecipe(data.recipe._id);
			await goto('/recipes');
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('recipeDetail.errorDelete'));
			deleting = false;
			confirmingDelete = false;
		}
	}
</script>

<div class="page" role="presentation" onpointerdown={onSwipeStart} onpointerup={onSwipeEnd}>
	<div class="back-row">
		<a class="back" href="/recipes">{t('recipeDetail.back')}</a>
		{#if prevId || nextId}
			<div class="prev-next">
				<a
					class="prev-next-link"
					class:disabled={!prevId}
					href={prevId ? `/recipes/${prevId}` : undefined}
					aria-disabled={!prevId}
				>
					{t('recipeDetail.prevRecipe')}
				</a>
				<a
					class="prev-next-link"
					class:disabled={!nextId}
					href={nextId ? `/recipes/${nextId}` : undefined}
					aria-disabled={!nextId}
				>
					{t('recipeDetail.nextRecipe')}
				</a>
			</div>
		{/if}
	</div>
	{#if data.recipe.photoId}
		<img class="hero" src={photoUrl(data.recipe.photoId)} alt={t('photo.alt', { name: data.recipe.title })} />
	{/if}
	<div class="header">
		<div>
			<h1>{data.recipe.title}</h1>
			<div class="meta">
				<span class="pill pill-{data.recipe.difficulty}">{tRaw('difficulty', data.recipe.difficulty)}</span>
				{#if data.recipe.totalTimeMinutes}<span>{t('recipes.minutes', { count: data.recipe.totalTimeMinutes })}</span>{/if}
				{#if data.recipe.servings}<span>{t('recipes.servesCount', { count: data.recipe.servings })}</span>{/if}
			</div>
			{#if isOwner}
				{#if writes.allowed && features.has('ratings')}<RecipeRating recipe={data.recipe} />{/if}
			{:else}
				<span class="shared-by">👪 {t('recipeDetail.sharedBy', { name: sharedBy ?? '…' })}</span>
			{/if}
		</div>
		<div class="header-actions">
			{#if features.has('print')}<button type="button" class="btn-outline" onclick={handlePrint}>{t('recipeDetail.print')}</button>{/if}
			{#if isOwner}
			{#if features.has('versionHistory')}<a href={`/recipes/${data.recipe._id}/history`} class="btn-outline">{t('recipeDetail.history')}</a>{/if}
			{/if}
			{#if writes.allowed && features.has('mealPlan')}<button type="button" class="btn-outline" onclick={() => (showPlan = true)}>{t('mealPlan.plan')}</button>{/if}
			{#if writes.allowed && features.has('collections')}<button type="button" class="btn-outline" onclick={() => (showCollections = true)}>{t('collections.add')}</button>{/if}
			{#if isOwner && writes.allowed}
				{#if features.has('shareLinks')}
					<button type="button" class="btn-outline" class:shared={!!data.recipe.shareToken} onclick={() => (showShare = true)}>
						{t('share.button')}
					</button>
				{/if}
				<a href={`/recipes/${data.recipe._id}/edit`} class="btn-outline">{t('recipeDetail.edit')}</a>
			{/if}
		</div>
	</div>

	{#if isOwner && writes.allowed && activePantry.households.length > 0}
		<label class="share-household">
			👪 {t('recipeDetail.sharedWith')}
			<select value={data.recipe.householdId ?? ''} onchange={(e) => setHousehold((e.target as HTMLSelectElement).value)}>
				<option value="">{t('recipeDetail.sharedWithNobody')}</option>
				{#each activePantry.households as h (h._id)}
					<option value={h._id}>{h.name}</option>
				{/each}
			</select>
		</label>
	{/if}

	{#if data.recipe.description}
		<p class="description">{data.recipe.description}</p>
	{/if}
	{#if data.recipe.sourceUrl}
		<a class="source" href={data.recipe.sourceUrl} target="_blank" rel="noopener noreferrer">{t('recipeDetail.source')} ↗</a>
	{/if}

	{#if features.has('nutrition') && data.recipe.nutrition?.[0] && Object.keys(data.recipe.nutrition[0]).length}
		{@const n = data.recipe.nutrition[0]}
		<p class="per-serving">
			<strong>{t('nutrition.perServing')}:</strong>
			{#if n.calories != null}{t('nutrition.kcal', { count: n.calories })}{/if}
			{#if n.protein != null} · P {n.protein}g{/if}
			{#if n.carbs != null} · C {n.carbs}g{/if}
			{#if n.fat != null} · F {n.fat}g{/if}
		</p>
	{/if}

	{#if features.has('saferPrepare')}
		<div class="scale-row">
			<span class="scale-label">{baseServings ? t('recipeDetail.servings') : t('recipeDetail.scale')}</span>
			<div class="scale-stepper">
				<button type="button" onclick={() => stepScale(-1)} aria-label={t('recipeDetail.decreaseServings')}>−</button>
				<span class="scale-value">{baseServings ? targetServings : `×${formatQuantity(multiplier)}`}</span>
				<button type="button" onclick={() => stepScale(1)} aria-label={t('recipeDetail.increaseServings')}>+</button>
			</div>
			{#if scale !== 1}
				<button
					type="button"
					class="scale-reset"
					onclick={() => {
						targetServings = data.recipe.servings ?? 1;
						multiplier = 1;
					}}
				>
					{t('recipeDetail.resetScale')}
				</button>
			{/if}
		</div>
	{/if}

	{#if features.has('unitToggle')}
		<div class="units-row" role="group" aria-label={t('units.label')}>
			{#each UNIT_SYSTEMS as system (system)}
				<button
					type="button"
					class="unit-btn"
					class:active={unitSystem.current === system}
					aria-pressed={unitSystem.current === system}
					onclick={() => unitSystem.set(system)}
				>
					{t(`units.${system}`)}
				</button>
			{/each}
		</div>
	{/if}

	<div class="field-label ingredients-label">
		<span>{t('recipeDetail.ingredients')}</span>
		{#if data.recipe.ingredients.length > 0}
			<span class="gathered-count">
				{t('recipeDetail.gatheredCount', {
					done: gathered.size,
					total: data.recipe.ingredients.length
				})}
			</span>
		{/if}
	</div>
	<div class="ingredients">
		{#each data.recipe.ingredients as ingredient, i}
			{@const shown = displayAmount(ingredient)}
			<button
				type="button"
				class="ingredient-row"
				class:gathered={gathered.has(i)}
				onclick={() => toggleGathered(i)}
			>
				<span class="ingredient-check" aria-hidden="true">{gathered.has(i) ? '✓' : ''}</span>
				<span class="ingredient-text">{inventoryName(ingredient.inventoryItemId)}</span>
				<span class="qty qty-amount" class:qty-short={shortBy(ingredient) > 0}>{shown.amount}</span>
				<span class="qty qty-unit" class:qty-short={shortBy(ingredient) > 0}>{shown.unit}</span>
				{#if shortBy(ingredient) > 0}
					<span class="short-note">
						{t('recipeDetail.shortBy', {
							amount: `${formatQuantity(shortBy(ingredient))} ${tRaw('unit', data.inventory[ingredient.inventoryItemId]?.unit ?? ingredient.unit ?? 'pcs')}`
						})}
					</span>
				{/if}
			</button>
		{/each}
	</div>

	<div class="field-label">{t('recipeDetail.instructions')}</div>
	<ol class="instructions">
		{#each instructionSteps as step}
			<li>
				{step.text}
				{#if step.duration !== null}
					<StepTimer seconds={step.duration} />
				{/if}
			</li>
		{/each}
	</ol>

	{#if canPrepare && writes.allowed}
		<button type="button" class="primary" disabled={quickPreparing} onclick={startPrepare}>
			{t('recipeDetail.prepare')}
		</button>
	{:else if !canPrepare}
		<p class="hint">{t('recipeDetail.cantPrepareShared')}</p>
	{/if}

	{#if canPrepare && missing.length > 0}
		<div class="banner">
			<strong>
				{t(missing.length === 1 ? 'recipeDetail.cantPrepare_one' : 'recipeDetail.cantPrepare_other', {
					count: missing.length
				})}
			</strong>
			{#each missing as item}
				<div>
					{item.name} ({item.needed}{item.unit ? ` ${tRaw('unit', item.unit)}` : ''})
					{#if findSubstitution(item.name)}
						<div class="substitution-hint">
							{t('recipeDetail.substitutionHint', { hint: findSubstitution(item.name)! })}
						</div>
					{/if}
				</div>
			{/each}
			{#if writes.allowed}
				<button type="button" class="add-missing-btn" onclick={openAddMissingToList}>
					{t('recipeDetail.addMissingToList')}
				</button>
			{/if}
		</div>
	{/if}

	{#if isOwner && writes.allowed}
		<div class="danger-zone">
			<button type="button" class="danger-link" onclick={() => (confirmingDelete = true)}>
				{t('recipeDetail.deleteRecipe')}
			</button>
		</div>
	{/if}
</div>

{#if showPlan}
	<PlanRecipeSheet recipeId={data.recipe._id} title={data.recipe.title} onClose={() => (showPlan = false)} />
{/if}

{#if showShare}
	<ShareLinkSheet
		recipeId={data.recipe._id}
		title={data.recipe.title}
		shared={!!data.recipe.shareToken}
		onClose={() => {
			showShare = false;
			invalidate(`app:recipe:${data.recipe._id}`);
		}}
	/>
{/if}

{#if showCollections}
	<CollectionPicker
		recipeId={data.recipe._id}
		onClose={() => {
			showCollections = false;
			invalidate('app:recipes');
		}}
	/>
{/if}

{#if showPrepareSheet}
	<PrepareSheet
		recipe={data.recipe}
		{scale}
		inventory={data.inventory}
		names={data.inventoryNames}
		onClose={() => (showPrepareSheet = false)}
		{onPrepared}
	/>
{/if}

{#if addingMissingToList}
	<div
		class="backdrop"
		role="presentation"
		onclick={() => (addingMissingToList = false)}
		onkeydown={(e) => e.key === 'Escape' && (addingMissingToList = false)}
	>
		<div
			class="picker"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
		>
			<h2>{t('recipeDetail.addMissingToListTitle')}</h2>
			{#if loadingLists}
				<p class="hint">{t('inventory.loadingLists')}</p>
			{:else if !shoppingLists || shoppingLists.length === 0}
				<p class="hint">{t('inventory.noLists')}</p>
			{:else}
				<div class="list-options">
					{#each shoppingLists as list (list._id)}
						<button
							type="button"
							class="list-option"
							onclick={() => addMissingToList(list._id!)}
							disabled={addingListId === list._id}
						>
							{addingListId === list._id ? t('common.adding') : list.name}
						</button>
					{/each}
				</div>
			{/if}
			<button type="button" class="outline" onclick={() => (addingMissingToList = false)}>
				{t('common.cancel')}
			</button>
		</div>
	</div>
{/if}

<ConfirmModal
	open={confirmingDelete}
	title={t('recipeDetail.deleteTitle')}
	message={t('recipeDetail.deleteMessage', { title: data.recipe.title })}
	confirmLabel={t('recipeDetail.deleteRecipe')}
	confirmingLabel={t('common.deleting')}
	cancelLabel={t('common.cancel')}
	confirming={deleting}
	onConfirm={confirmDelete}
	onCancel={() => (confirmingDelete = false)}
/>

<style>
	.hint {
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	.page {
		max-width: 480px;
		margin: 0 auto;
		padding: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
		touch-action: pan-y;
	}
	.back-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem;
	}
	.back {
		align-self: flex-start;
		font-size: 0.85rem;
		color: var(--accent);
		text-decoration: none;
	}
	.prev-next {
		display: flex;
		gap: 0.9rem;
	}
	.prev-next-link {
		font-size: 0.85rem;
		color: var(--accent);
		text-decoration: none;
	}
	.prev-next-link.disabled {
		color: var(--ink-soft);
		opacity: 0.4;
		pointer-events: none;
	}
	.header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 0.75rem;
	}
	h1 {
		margin: 0 0 0.2rem;
	}
	.meta {
		display: flex;
		gap: 0.5rem;
		font-size: 0.8rem;
		color: var(--ink-soft);
	}
	.pill {
		font-size: 0.7rem;
		font-weight: 600;
		padding: 0.1rem 0.5rem;
		border-radius: 999px;
		text-transform: capitalize;
	}
	.pill-easy {
		background: var(--good-soft);
		color: var(--good);
	}
	.pill-medium {
		background: var(--warn-soft);
		color: var(--warn);
	}
	.pill-hard {
		background: var(--bad-soft);
		color: var(--bad);
	}
	.description {
		color: var(--ink-soft);
		font-size: 0.9rem;
		line-height: 1.5;
	}
	.field-label {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--ink-soft);
	}
	.ingredients-label {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}
	.gathered-count {
		font-variant-numeric: tabular-nums;
		text-transform: none;
	}
	/* STO-150: shared columns (check | name | amount | unit), so scaling changes only the
	   amount text and names keep their wrap width. */
	.ingredients {
		display: grid;
		grid-template-columns: 1.2rem minmax(0, 1fr) minmax(5ch, max-content) max-content;
		column-gap: 0.5rem;
	}
	.ingredient-row {
		display: grid;
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		align-items: center;
		width: 100%;
		border: none;
		background: none;
		text-align: left;
		font-size: 0.9rem;
		padding: 0.4rem 0;
		border-bottom: 1px solid var(--line);
		color: inherit;
		cursor: pointer;
	}
	.ingredient-check {
		flex: 0 0 auto;
		width: 1.2rem;
		height: 1.2rem;
		border: 1px solid var(--line);
		border-radius: 4px;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.75rem;
		color: var(--paper-raised);
	}
	.ingredient-row.gathered .ingredient-check {
		background: var(--accent);
		border-color: var(--accent);
	}
	.ingredient-text {
		flex: 1;
		min-width: 0;
	}
	.ingredient-row.gathered .ingredient-text {
		color: var(--ink-soft);
		text-decoration: line-through;
	}
	.btn-outline.shared {
		border-color: var(--accent);
		color: var(--accent);
	}
	.shared-by {
		font-size: var(--text-sm);
		color: var(--accent);
	}
	.share-household {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: var(--text-sm);
	}
	.share-household select {
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--paper-raised);
		color: var(--ink);
		font: inherit;
		padding: 0.25rem 0.4rem;
	}
	.header-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.4rem;
		flex: 0 1 auto;
	}
	.units-row {
		display: flex;
		gap: 0.3rem;
	}
	.unit-btn {
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--paper-raised);
		color: var(--ink);
		font: inherit;
		font-size: var(--text-xs);
		padding: 0.25rem 0.6rem;
		cursor: pointer;
	}
	.unit-btn.active {
		background: var(--ink);
		border-color: var(--ink);
		color: var(--paper-raised);
	}
	.source {
		font-size: var(--text-sm);
		color: var(--accent);
	}
	.hero {
		width: 100%;
		max-height: 260px;
		object-fit: cover;
		border-radius: 12px;
	}
	.per-serving {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.scale-row {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}
	.scale-label {
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.scale-stepper {
		display: flex;
		align-items: center;
		border: 1px solid var(--line);
		border-radius: 8px;
		overflow: hidden;
	}
	.scale-stepper button {
		border: none;
		background: var(--paper-raised);
		color: var(--ink);
		width: 2rem;
		height: 2rem;
		font-size: 1rem;
		cursor: pointer;
	}
	.scale-value {
		min-width: 5ch;
		text-align: center;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.scale-reset {
		border: none;
		background: none;
		color: var(--accent);
		font: inherit;
		font-size: var(--text-xs);
		text-decoration: underline;
		cursor: pointer;
	}
	.qty-short {
		color: var(--bad);
	}
	.short-note {
		grid-column: 3 / -1;
		text-align: end;
		font-size: var(--text-xs);
		color: var(--bad);
	}
	.qty {
		color: var(--ink-soft);
		white-space: nowrap;
	}
	.qty-amount {
		text-align: end;
		font-variant-numeric: tabular-nums lining-nums;
	}
	/* Older WebViews without subgrid: fixed-width cells per row. */
	@supports not (grid-template-columns: subgrid) {
		.ingredient-row {
			grid-template-columns: 1.2rem minmax(0, 1fr) minmax(5ch, max-content) minmax(4.5em, max-content);
		}
	}
	.instructions {
		padding-left: 1.1rem;
		font-size: 0.9rem;
		line-height: 1.6;
	}
	.instructions li {
		margin-bottom: 0.4rem;
	}
	.btn-outline {
		border: 1px solid var(--line);
		border-radius: 8px;
		padding: 0.4rem 0.75rem;
		font-size: 0.85rem;
		text-decoration: none;
		color: var(--ink);
		background: var(--paper-raised);
		flex: 0 0 auto;
		font-family: inherit;
		cursor: pointer;
	}
	.primary {
		padding: 0.75rem;
		border-radius: 8px;
		border: none;
		background: var(--accent);
		color: var(--paper-raised);
		font-weight: 600;
		cursor: pointer;
	}
	.danger-zone {
		margin-top: 0.6rem;
		padding-top: 1.25rem;
		border-top: 1px solid var(--line);
		display: flex;
	}
	.danger-link {
		border: none;
		background: none;
		color: var(--bad);
		font-size: 0.85rem;
		text-decoration: underline;
		cursor: pointer;
		padding: 0;
	}
	.banner {
		background: var(--bad-soft);
		color: var(--bad);
		border-radius: 8px;
		padding: 0.7rem 0.8rem;
		font-size: 0.85rem;
		line-height: 1.5;
	}
	.banner strong {
		display: block;
		margin-bottom: 0.2rem;
	}
	.substitution-hint {
		font-size: 0.8rem;
		font-style: italic;
		opacity: 0.85;
		margin-top: 0.1rem;
	}
	.add-missing-btn {
		margin-top: 0.6rem;
		padding: 0.5rem 0.8rem;
		border-radius: 8px;
		border: 1px solid var(--bad);
		background: var(--paper-raised);
		color: var(--bad);
		font-weight: 600;
		font-size: 0.85rem;
		cursor: pointer;
	}
	.backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.45);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1.25rem;
		z-index: 100;
	}
	.picker {
		width: 100%;
		max-width: 340px;
		background: var(--paper-raised);
		border: 1px solid var(--line);
		border-radius: 12px;
		padding: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.picker h2 {
		margin: 0;
		font-size: 1rem;
	}
	.list-options {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.list-option {
		text-align: left;
		padding: 0.6rem 0.7rem;
		border-radius: 8px;
		border: 1px solid var(--line);
		background: var(--paper);
		color: var(--ink);
		cursor: pointer;
	}
	.picker .outline {
		padding: 0.6rem;
		border-radius: 8px;
		border: 1px solid var(--line);
		background: var(--paper-raised);
		color: var(--ink);
		font-weight: 600;
		cursor: pointer;
	}
</style>
