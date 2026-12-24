<script lang="ts">
	import { features } from '$lib/state/features.svelte';
	import { goto, invalidate } from '$app/navigation';
	import { onDestroy } from 'svelte';
	import RecipeForm from '$lib/components/RecipeForm.svelte';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { unsavedChangesGuard } from '$lib/utils/unsavedChangesGuard.svelte';
	import { updateRecipe } from '$lib/api/recipes';
	import { deleteInventoryItem } from '$lib/api/inventory';
	import ImportSummary from '$lib/components/ImportSummary.svelte';
	import { importSummary } from '$lib/state/importSummary.svelte';
	import { ApiError } from '$lib/api/client';
	import { toast } from '$lib/state/toast.svelte';
	import { t } from '$lib/i18n/index.svelte';
	import type { NewRecipe } from '$lib/types/recipe';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let submitting = $state(false);
	let dirty = $state(false);
	// Saved on the history entry, not the recipe.
	let editNote = $state('');
	const leaveGuard = unsavedChangesGuard(() => dirty);

	// STO-154: right after an import, optionally undo any new inventory item it made.
	let form = $state<ReturnType<typeof RecipeForm>>();
	let summary = $derived(importSummary.current?.recipeId === data.recipe._id ? importSummary.current : null);
	let removedIds = $state<string[]>([]);
	let inventoryItems = $derived(data.inventoryItems.filter((i) => !removedIds.includes(i._id)));
	// Only right after the import: later, a new item may already be used elsewhere.
	onDestroy(() => {
		if (importSummary.current?.recipeId === data.recipe._id) importSummary.current = null;
	});

	async function removeImported(item: { _id: string; name: string }) {
		try {
			// Drop its lines from the saved recipe first, so nothing points at a deleted item.
			const gone = [...removedIds, item._id];
			await updateRecipe(data.recipe._id, { ingredients: data.recipe.ingredients.filter((i) => !gone.includes(i.inventoryItemId)) });
			removedIds = gone;
			form?.dropIngredientsFor(item._id);
			if (importSummary.current) {
				importSummary.current = { ...importSummary.current, created: importSummary.current.created.filter((c) => c._id !== item._id) };
			}
			await deleteInventoryItem(item._id);
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('import.removeError'));
		}
	}

	async function handleSubmit(recipe: NewRecipe) {
		submitting = true;
		try {
			await updateRecipe(data.recipe._id, { ...recipe, editNote: editNote.trim() || undefined });
			await invalidate(`app:recipe:${data.recipe._id}`);
			leaveGuard.allowNext();
			await goto(`/recipes/${data.recipe._id}`);
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('recipeEdit.error'));
		} finally {
			submitting = false;
		}
	}
</script>

<div class="page">
	<a class="back" href={`/recipes/${data.recipe._id}`}>‹ {data.recipe.title}</a>
	<h1>{t('recipeEdit.title')}</h1>
	{#if features.has('versionHistory')}
		<input
			class="edit-note"
			type="text"
			maxlength="500"
			placeholder={t('recipeEdit.notePlaceholder')}
			aria-label={t('recipeEdit.notePlaceholder')}
			bind:value={editNote}
		/>
	{/if}
	{#if summary}
		<ImportSummary {summary} onRemove={removeImported} />
	{/if}
	<RecipeForm
		bind:this={form}
		{inventoryItems}
		initial={data.recipe}
		submitLabel={t('recipeEdit.saveLabel')}
		{submitting}
		onSubmit={handleSubmit}
		bind:dirty
	/>
</div>

<ConfirmModal
	open={leaveGuard.confirming}
	title={t('unsaved.title')}
	message={t('unsaved.message')}
	confirmLabel={t('unsaved.discard')}
	confirmingLabel={t('unsaved.discard')}
	cancelLabel={t('common.cancel')}
	onConfirm={leaveGuard.confirmLeave}
	onCancel={leaveGuard.cancelLeave}
/>

<style>
	.page {
		max-width: 480px;
		margin: 0 auto;
		padding: 1.25rem;
	}
	.edit-note {
		width: 100%;
		box-sizing: border-box;
		margin-bottom: 0.75rem;
		padding: 0.55rem 0.7rem;
		border: 1px dashed var(--line);
		border-radius: 8px;
		background: var(--paper-raised);
		color: var(--ink);
		font: inherit;
		font-size: max(16px, var(--text-base));
	}
	.back {
		display: inline-block;
		margin-bottom: 0.5rem;
		font-size: 0.85rem;
		color: var(--accent);
		text-decoration: none;
	}
</style>
