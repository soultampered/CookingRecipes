<script lang="ts">
	import { onMount, onDestroy, tick } from 'svelte';
	import { listShoppingLists, createShoppingList } from '#lib/api/shoppingLists.ts';
	import { activePantry } from '#lib/state/activePantry.svelte.ts';
	import { keyboardInset } from '#lib/state/keyboardInset.svelte.ts';
	import { ApiError } from '#lib/api/client.ts';
	import { toast } from '#lib/state/toast.svelte.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import type { ShoppingList } from '#lib/types/shoppingList.ts';

	// Shopping-list picker with inline "create list & add" (STO-146).
	let {
		title,
		defaultName,
		onPick,
		onClose
	}: {
		title: string;
		defaultName: string;
		// Resolves on success (caller toasts + closes); throws to keep the picker open.
		onPick: (listId: string) => Promise<void>;
		onClose: () => void;
	} = $props();

	let lists = $state<ShoppingList[] | null>(null);
	let busyId = $state<string | null>(null);
	let creating = $state(false);
	let showCreate = $state(false);
	let name = $state('');
	let nameInput = $state<HTMLInputElement>();
	let destroyed = false;
	onDestroy(() => (destroyed = true));

	onMount(async () => {
		try {
			const loaded = await activePantry.load(listShoppingLists);
			if (destroyed) return;
			lists = loaded;
			if (loaded.length === 0) openCreate(false);
		} catch (err) {
			// Already closed: don't toast or close a picker opened since.
			if (destroyed) return;
			toast.push(err instanceof ApiError ? err.message : t('inventory.errorLoadLists'));
			onClose();
		}
	});

	async function openCreate(focus = true) {
		name = defaultName;
		showCreate = true;
		if (focus) {
			await tick();
			nameInput?.select();
		}
	}

	async function pick(listId: string) {
		if (busyId || creating) return;
		busyId = listId;
		try {
			await onPick(listId);
		} catch {
			// caller already toasted
		} finally {
			busyId = null;
		}
	}

	async function createAndAdd(event: SubmitEvent) {
		event.preventDefault();
		const trimmed = name.trim();
		if (!trimmed || creating || busyId) return;
		creating = true;
		let list: ShoppingList;
		try {
			list = await createShoppingList({ name: trimmed, items: [], householdId: activePantry.current });
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingListNew.error'));
			creating = false;
			return;
		}
		// Created: show it as a normal option so a failed add can be retried by tapping it.
		lists = [...(lists ?? []), list];
		showCreate = false;
		creating = false;
		await pick(list._id!);
	}
</script>

<div
	class="backdrop"
	role="presentation"
	style:padding-bottom="calc(1.25rem + {keyboardInset.current}px)"
	onclick={onClose}
	onkeydown={(e) => e.key === 'Escape' && onClose()}
>
	<div
		class="picker"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		onclick={(e) => e.stopPropagation()}
		onkeydown={(e) => {
			e.stopPropagation();
			if (e.key === 'Escape') onClose();
		}}
	>
		<h2>{title}</h2>
		{#if !lists}
			<p class="hint">{t('inventory.loadingLists')}</p>
		{:else}
			{#if lists.length === 0}
				<p class="hint">{t('inventory.noLists')}</p>
			{:else}
				<div class="list-options">
					{#each lists as list (list._id)}
						<button
							type="button"
							class="list-option"
							onclick={() => pick(list._id!)}
							disabled={busyId !== null || creating}
						>
							{busyId === list._id ? t('common.adding') : list.name}
						</button>
					{/each}
				</div>
			{/if}
			{#if showCreate}
				<form class="create" onsubmit={createAndAdd}>
					<input
						bind:this={nameInput}
						type="text"
						bind:value={name}
						maxlength="100"
						aria-label={t('listPicker.name')}
						placeholder={t('listPicker.name')}
					/>
					<button type="submit" class="primary" disabled={!name.trim() || creating || busyId !== null}>
						{creating ? t('common.creating') : t('listPicker.createAndAdd')}
					</button>
				</form>
			{:else}
				<button type="button" class="new-list" onclick={() => openCreate()} disabled={busyId !== null}>
					+ {t('listPicker.newList')}
				</button>
			{/if}
		{/if}
		<button type="button" class="outline" onclick={onClose}>
			{t('common.cancel')}
		</button>
	</div>
</div>

<style>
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
		max-height: 100%;
		background: var(--paper-raised);
		border: 1px solid var(--line);
		border-radius: 12px;
		padding: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.picker > :not(.list-options) {
		flex-shrink: 0;
	}
	.picker h2 {
		margin: 0;
		font-size: 1rem;
	}
	.hint {
		margin: 0;
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	.list-options {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		max-height: 50vh;
		/* Shrinks first so the name field stays above the keyboard. */
		flex: 0 1 auto;
		min-height: 0;
		overflow-y: auto;
	}
	.list-option {
		text-align: left;
		padding: 0.6rem 0.7rem;
		min-height: 44px;
		border-radius: 8px;
		border: 1px solid var(--line);
		background: var(--paper);
		color: var(--ink);
		cursor: pointer;
	}
	.create {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.create input {
		padding: 0.6rem 0.7rem;
		border-radius: 8px;
		border: 1px solid var(--line);
		background: var(--paper);
		color: var(--ink);
		font: inherit;
		/* 16px floor: iOS zooms into smaller focused fields (STO-144). */
		font-size: max(16px, var(--text-base));
	}
	.primary {
		padding: 0.6rem;
		min-height: 44px;
		border-radius: 8px;
		border: none;
		background: var(--accent);
		color: var(--paper-raised);
		font-weight: 600;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.6;
	}
	.new-list {
		align-self: flex-start;
		min-height: 44px;
		padding: 0 0.2rem;
		border: none;
		background: none;
		color: var(--accent);
		font-weight: 600;
		cursor: pointer;
	}
	.outline {
		padding: 0.6rem;
		border-radius: 8px;
		border: 1px solid var(--line);
		background: var(--paper-raised);
		color: var(--ink);
		font-weight: 600;
		cursor: pointer;
	}
</style>
