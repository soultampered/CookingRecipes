<script lang="ts">
	import { writes } from '$lib/state/writes.svelte';
	import { features } from '$lib/state/features.svelte';
	import { goto, invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { fly, fade } from 'svelte/transition';
	import {
		addItem,
		deleteShoppingList,
		removeItem,
		toggleItemChecked,
		updateShoppingList,
		updateListItems
	} from '$lib/api/shoppingLists';
	import { ApiError } from '$lib/api/client';
	import { toast } from '$lib/state/toast.svelte';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { categoryOrder } from '$lib/state/categoryOrder.svelte';
	import { t, tRaw } from '$lib/i18n/index.svelte';
	import { swipeToDelete } from '$lib/utils/swipeToDelete.svelte';
	import { dragToReorder } from '$lib/utils/dragToReorder.svelte';
	import QuantityStepper from '$lib/components/QuantityStepper.svelte';
	import { hapticLight } from '$lib/utils/haptics';
	import { keyboardInset } from '$lib/state/keyboardInset.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import EditModeToggle from '$lib/components/EditModeToggle.svelte';
	import { shoppingListTemplates } from '$lib/state/shoppingListTemplates.svelte';
	import type { ShoppingListItem } from '$lib/types/shoppingList';
	import { money } from '$lib/utils/money';
	import { priceKey } from '$lib/api/prices';
	import BarcodeScanButton from '$lib/components/BarcodeScanButton.svelte';
	import { instacartLink } from '$lib/api/integrations';
	import { Capacitor } from '@capacitor/core';

	let openingInstacart = $state(false);
	async function orderOnInstacart() {
		openingInstacart = true;
		// Browsers block window.open after an await: open the tab on tap, point it at Instacart later.
		const tab = Capacitor.isNativePlatform() ? null : window.open('', '_blank');
		try {
			const { url } = await instacartLink(data.list._id!);
			if (tab) {
				tab.opener = null;
				tab.location.href = url;
			} else {
				window.open(url, '_blank', 'noopener');
			}
		} catch (err) {
			tab?.close();
			toast.push(err instanceof ApiError ? err.message : t('instacart.error'));
		} finally {
			openingInstacart = false;
		}
	}
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let itemName = $state('');
	let itemNameInput: HTMLInputElement | undefined = $state();

	function focusAddItem() {
		itemNameInput?.focus();
	}

	onMount(() => {
		if (page.url.searchParams.get('focus') === '1') focusAddItem();
	});
	let itemQuantity = $state(1);
	let adding = $state(false);
	let deleting = $state(false);
	let removingItemId = $state<string | null>(null);
	let confirmingDeleteList = $state(false);
	const itemSwipe = swipeToDelete();
	const itemDrag = dragToReorder();

	let editingQuantityId = $state<string | null>(null);
	let quantityDraft = $state(1);
	let savingQuantity = $state(false);

	function startEditQuantity(item: ShoppingListItem) {
		editingQuantityId = item._id!;
		quantityDraft = item.quantity;
	}

	async function commitQuantity(itemId: string) {
		savingQuantity = true;
		try {
			const reordered = data.list.items.map((i) =>
				i._id === itemId ? { ...i, quantity: quantityDraft } : i
			);
			await updateListItems(data.list, reordered);
			await invalidate(`app:shopping-list:${data.list._id}`);
			editingQuantityId = null;
		} catch (err) {
			await itemsSaveFailed(err);
		} finally {
			savingQuantity = false;
		}
	}

	// Someone else changed the list: show theirs, don't overwrite.
	async function itemsSaveFailed(err: unknown) {
		if (err instanceof ApiError && err.status === 409) {
			toast.push(t('shoppingList.changedElsewhere'), 'info');
			await invalidate(`app:shopping-list:${data.list._id}`);
			return;
		}
		toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorUpdateItem'));
	}

	// Per-unit prices + an optional trip budget.
	let editingPriceId = $state<string | null>(null);
	let priceDraft = $state<number | null>(null);
	let editingBudget = $state(false);
	let budgetDraft = $state<number | null>(null);

	let lineTotal = (i: ShoppingListItem) => (i.price ?? 0) * i.quantity;
	let estTotal = $derived(data.list.items.reduce((sum, i) => sum + lineTotal(i), 0));
	let cartTotal = $derived(data.list.items.filter((i) => i.checked).reduce((sum, i) => sum + lineTotal(i), 0));
	let unpricedCount = $derived(data.list.items.filter((i) => i.price == null).length);
	let hasPrices = $derived(data.list.items.some((i) => i.price != null));

	function startEditPrice(item: ShoppingListItem) {
		editingPriceId = item._id!;
		priceDraft = item.price ?? null;
	}

	async function commitPrice(itemId: string) {
		const price = priceDraft == null || Number.isNaN(Number(priceDraft)) ? null : Math.max(0, Number(priceDraft));
		try {
			const items = data.list.items.map((i) => (i._id === itemId ? { ...i, price } : i));
			await updateListItems(data.list, items);
			await invalidate(`app:shopping-list:${data.list._id}`);
			editingPriceId = null;
		} catch (err) {
			await itemsSaveFailed(err);
		}
	}

	let editingStore = $state(false);
	let storeDraft = $state('');

	async function commitStore() {
		try {
			await updateShoppingList(data.list._id!, { store: storeDraft.trim() || null });
			await invalidate(`app:shopping-list:${data.list._id}`);
			editingStore = false;
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorUpdateItem'));
		}
	}

	function priceHint(item: ShoppingListItem): { text: string; cheaper: boolean } | null {
		if (!features.has('priceWatch')) return null;
		const p = data.prices[priceKey(item.name)];
		if (!p) return null;
		const current = item.price ?? p.lastPrice;
		if (p.cheapestStore && p.cheapestPrice != null && p.cheapestStore !== data.list.store && p.cheapestPrice < current) {
			return { text: t('cost.cheaperAt', { store: p.cheapestStore, amount: money(p.cheapestPrice) }), cheaper: true };
		}
		return {
			text: p.lastStore
				? t('cost.lastPaidAt', { amount: money(p.lastPrice), store: p.lastStore })
				: t('cost.lastPaid', { amount: money(p.lastPrice) }),
			cheaper: false
		};
	}

	async function commitBudget() {
		const budget = budgetDraft == null || Number.isNaN(Number(budgetDraft)) ? null : Math.max(0, Number(budgetDraft));
		try {
			await updateShoppingList(data.list._id!, { budget });
			await invalidate(`app:shopping-list:${data.list._id}`);
			editingBudget = false;
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorUpdateItem'));
		}
	}

	let selectMode = $state(false);
	let selectedIds = $state<Set<string>>(new Set());
	let bulkActing = $state(false);
	let confirmingBulkDelete = $state(false);

	function toggleSelectMode() {
		selectMode = !selectMode;
		selectedIds = new Set();
	}

	// Reorder mode: drag only.
	let reorderMode = $state(false);
	function toggleReorderMode() {
		reorderMode = !reorderMode;
		itemDrag.cancel();
		for (const i of data.list.items) itemSwipe.close(i._id!);
	}

	function toggleSelected(id: string) {
		const next = new Set(selectedIds);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		selectedIds = next;
	}

	// Swipe in normal mode, drag in reorder mode, neither while selecting.
	function rowPointerDown(e: PointerEvent, id: string, orderedIds: string[]) {
		if (reorderMode) itemDrag.onPointerDown(e, id, orderedIds);
		else if (!selectMode) itemSwipe.onPointerDown(e, id);
	}
	function rowPointerMove(e: PointerEvent, id: string, orderedIds: string[]) {
		if (reorderMode) itemDrag.onPointerMove(e, id, orderedIds);
		else if (!selectMode) itemSwipe.onPointerMove(e, id);
	}
	function rowPointerUp(
		id: string,
		orderedIds: string[],
		onReorder: (fromIndex: number, toIndex: number) => void
	) {
		if (reorderMode) itemDrag.onPointerUp(id, onReorder);
		else if (!selectMode) itemSwipe.onPointerUp(id);
	}
	function rowPointerCancel(id: string) {
		itemDrag.cancel();
		itemSwipe.onPointerUp(id);
	}

	async function bulkMarkChecked() {
		// toggleItemChecked flips server-side state with no body, so only touch items that are
		// currently unchecked — otherwise an already-checked item selected alongside unchecked
		// ones would get flipped back off instead of staying checked.
		const ids = [...selectedIds].filter((id) => !data.list.items.find((i) => i._id === id)?.checked);
		if (ids.length === 0) {
			toggleSelectMode();
			return;
		}
		bulkActing = true;
		try {
			await Promise.all(ids.map((id) => toggleItemChecked(data.list._id!, id)));
			await invalidate(`app:shopping-list:${data.list._id}`);
			toggleSelectMode();
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorUpdateItem'));
		} finally {
			bulkActing = false;
		}
	}

	async function confirmBulkDelete() {
		bulkActing = true;
		try {
			await Promise.all([...selectedIds].map((id) => removeItem(data.list._id!, id)));
			await invalidate(`app:shopping-list:${data.list._id}`);
			confirmingBulkDelete = false;
			toggleSelectMode();
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorRemoveItem'));
		} finally {
			bulkActing = false;
		}
	}

	let checkedCount = $derived(data.list.items.filter((i) => i.checked).length);
	let confirmingClearChecked = $state(false);
	let clearingChecked = $state(false);

	async function confirmClearChecked() {
		clearingChecked = true;
		try {
			const checkedIds = data.list.items.filter((i) => i.checked).map((i) => i._id!);
			await Promise.all(checkedIds.map((id) => removeItem(data.list._id!, id)));
			await invalidate(`app:shopping-list:${data.list._id}`);
			confirmingClearChecked = false;
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorRemoveItem'));
		} finally {
			clearingChecked = false;
		}
	}

	// Item order is real server data (not a client-only preference like categoryOrder/
	// shoppingListOrder), so a drag needs to end in a single PATCH. dragToReorder never
	// touches the backing array during the drag itself (only visual per-row offsets, resolved
	// once on release), so there's exactly one reorder call — and therefore exactly one PATCH
	// — per drag gesture, not one per sibling crossed.
	async function reorderItemsInCategory(category: string, fromIndex: number, toIndex: number) {
		const group = data.list.items.filter((i) => (i.category ?? '') === category);
		const copy = [...group];
		const [moved] = copy.splice(fromIndex, 1);
		copy.splice(toIndex, 0, moved);
		let cursor = 0;
		const reordered = data.list.items.map((i) =>
			(i.category ?? '') === category ? copy[cursor++] : i
		);
		try {
			await updateListItems(data.list, reordered);
			await invalidate(`app:shopping-list:${data.list._id}`);
		} catch (err) {
			await itemsSaveFailed(err);
		}
	}

	let editingName = $state(false);
	let nameDraft = $state(data.list.name);
	let savingName = $state(false);

	async function handleAddItem(event: SubmitEvent) {
		event.preventDefault();
		adding = true;
		try {
			// Category is derived server-side from the item name — see STO-18.
			await addItem(data.list._id!, { name: itemName, quantity: itemQuantity });
			itemName = '';
			itemQuantity = 1;
			await invalidate(`app:shopping-list:${data.list._id}`);
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorAddItem'));
		} finally {
			adding = false;
		}
	}

	let quickAdding = $state<string | null>(null);
	// STO-112: suggestions live in a side panel, closed on load ("collapsed unless I
	// click"). Transient — no persistence needed, a closed drawer is the resting state.
	let showSuggestions = $state(false);

	async function handleQuickAdd(name: string) {
		quickAdding = name;
		try {
			await addItem(data.list._id!, { name, quantity: 1 });
			await invalidate(`app:shopping-list:${data.list._id}`);
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorAddItem'));
		} finally {
			quickAdding = null;
		}
	}

	// User's own aisle-order preference first (see STO-26), uncategorized items last.
	let groupedItems = $derived.by(() => {
		const groups = new Map<string, ShoppingListItem[]>();
		for (const item of data.list.items) {
			const key = item.category ?? '';
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)!.push(item);
		}
		const ordered: [string, ShoppingListItem[]][] = [];
		for (const category of categoryOrder.current) {
			if (groups.has(category)) ordered.push([category, groups.get(category)!]);
		}
		if (groups.has('')) ordered.push(['', groups.get('')!]);
		return ordered;
	});

	async function handleToggle(itemId: string) {
		hapticLight();
		try {
			await toggleItemChecked(data.list._id!, itemId);
			await invalidate(`app:shopping-list:${data.list._id}`);
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorUpdateItem'));
		}
	}

	async function confirmRemove() {
		const itemId = removingItemId;
		if (!itemId) return;
		try {
			await removeItem(data.list._id!, itemId);
			await invalidate(`app:shopping-list:${data.list._id}`);
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorRemoveItem'));
		} finally {
			removingItemId = null;
		}
	}

	function focusOnMount(node: HTMLInputElement) {
		node.focus();
	}

	function registerItemDragRef(node: HTMLElement, id: string) {
		itemDrag.registerRef(id, node);
		return {
			destroy() {
				itemDrag.registerRef(id, null);
			}
		};
	}

	function startEditName() {
		if (!writes.allowed) return;
		nameDraft = data.list.name;
		editingName = true;
	}

	async function saveName() {
		const trimmed = nameDraft.trim();
		if (!trimmed || trimmed === data.list.name) {
			editingName = false;
			return;
		}
		savingName = true;
		try {
			await updateShoppingList(data.list._id!, { name: trimmed });
			await invalidate(`app:shopping-list:${data.list._id}`);
			editingName = false;
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorRename'));
		} finally {
			savingName = false;
		}
	}

	async function confirmDeleteList() {
		deleting = true;
		try {
			await deleteShoppingList(data.list._id!);
			await goto('/shopping-lists');
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('shoppingList.errorDelete'));
			deleting = false;
			confirmingDeleteList = false;
		}
	}

	let savingTemplate = $state(false);
	let templateSaved = $state(false);

	async function saveAsTemplate() {
		savingTemplate = true;
		try {
			await shoppingListTemplates.save(
				data.list.name,
				data.list.items.map((i) => ({ name: i.name, quantity: i.quantity }))
			);
			templateSaved = true;
			setTimeout(() => (templateSaved = false), 2000);
		} finally {
			savingTemplate = false;
		}
	}
</script>

<div class="page">
	<a class="back" href="/shopping-lists">{t('shoppingList.back')}</a>

	{#if editingName}
		<form
			class="rename-form"
			onsubmit={(e) => {
				e.preventDefault();
				saveName();
			}}
		>
			<input type="text" bind:value={nameDraft} maxlength="100" required use:focusOnMount />
			<button type="submit" disabled={savingName}>
				{savingName ? t('common.saving') : t('common.save')}
			</button>
			<button
				type="button"
				class="outline"
				onclick={() => (editingName = false)}
				disabled={savingName}
			>
				{t('common.cancel')}
			</button>
		</form>
	{:else}
		<div class="title-row">
			<h1>{data.list.name}</h1>
			<button
				type="button"
				class="edit-btn"
				onclick={startEditName}
				aria-label={t('shoppingList.renameAriaLabel')}
			>
				✎
			</button>
		</div>
	{/if}

	{#if data.recentNames.length > 0}
		<button
			type="button"
			class="suggestions-trigger"
			onclick={() => (showSuggestions = true)}
		>
			{t('shoppingList.suggestionsLabel')}
			<span class="suggestions-count">{data.recentNames.length}</span>
		</button>
	{/if}

	{#if features.has('priceWatch')}
		<div class="store-row">
			<span class="store-label">{t('cost.store')}:</span>
			{#if editingStore}
				<form
					class="store-edit"
					onsubmit={(e) => {
						e.preventDefault();
						commitStore();
					}}
				>
					<input type="text" maxlength="80" placeholder={t('cost.storePlaceholder')} bind:value={storeDraft} use:focusOnMount />
					<button type="submit">✓</button>
				</form>
			{:else}
				<button
					type="button"
					class="store-btn"
					onclick={() => {
						storeDraft = data.list.store ?? '';
						editingStore = true;
					}}
				>
					{data.list.store ?? t('cost.storePlaceholder')}
				</button>
			{/if}
		</div>
	{/if}

	{#if features.has('budget') && data.list.items.length > 0}
		<div class="cost-bar">
			<div class="cost-totals">
				{#if hasPrices}
					<span>{t('cost.total', { amount: money(estTotal) })}</span>
					<span class="muted">{t('cost.inCart', { amount: money(cartTotal) })}</span>
					{#if unpricedCount > 0}<span class="muted">{t('cost.unpriced', { count: unpricedCount })}</span>{/if}
				{/if}
			</div>
			{#if editingBudget}
				<form
					class="budget-edit"
					onsubmit={(e) => {
						e.preventDefault();
						commitBudget();
					}}
				>
					<input type="number" inputmode="decimal" min="0" step="0.01" bind:value={budgetDraft} aria-label={t('cost.budgetAria')} use:focusOnMount />
					<button type="submit">✓</button>
				</form>
			{:else if data.list.budget != null}
				<button
					type="button"
					class="budget"
					class:over={estTotal > data.list.budget}
					onclick={() => {
						budgetDraft = data.list.budget ?? null;
						editingBudget = true;
					}}
				>
					{t('cost.budget')}
					{money(data.list.budget)} ·
					{estTotal > data.list.budget
						? t('cost.over', { amount: money(estTotal - data.list.budget) })
						: t('cost.left', { amount: money(data.list.budget - estTotal) })}
				</button>
			{:else}
				<button
					type="button"
					class="budget muted"
					onclick={() => {
						budgetDraft = null;
						editingBudget = true;
					}}
				>
					{t('cost.setBudget')}
				</button>
			{/if}
		</div>
	{/if}

	{#if data.list.items.length === 0}
		<EmptyState
			message={t('shoppingList.empty')}
			ctaLabel={t('shoppingList.addFirstItem')}
			onCta={focusAddItem}
		/>
	{:else}
		<div class="select-toolbar">
			{#if selectMode}
				<span class="select-count">{t('shoppingList.selectedCount', { count: selectedIds.size })}</span>
				<div class="select-actions">
					<button
						type="button"
						class="select-action"
						disabled={selectedIds.size === 0 || bulkActing}
						onclick={bulkMarkChecked}
					>
						{t('shoppingList.checkSelected')}
					</button>
					<button
						type="button"
						class="select-action danger"
						disabled={selectedIds.size === 0 || bulkActing}
						onclick={() => (confirmingBulkDelete = true)}
					>
						{t('shoppingList.deleteSelected')}
					</button>
					<button type="button" class="select-action outline" onclick={toggleSelectMode}>
						{t('common.cancel')}
					</button>
				</div>
			{:else if reorderMode}
				<div class="select-actions">
					<EditModeToggle editing onToggle={toggleReorderMode} />
				</div>
			{:else if writes.allowed}
				<div class="select-actions">
					<button type="button" class="select-action outline" onclick={toggleSelectMode}>
						{t('shoppingList.selectItems')}
					</button>
					{#if data.list.items.length > 1}
						<EditModeToggle editing={false} onToggle={toggleReorderMode} />
					{/if}
					{#if checkedCount > 0}
						<button
							type="button"
							class="select-action outline"
							onclick={() => (confirmingClearChecked = true)}
						>
							{t('shoppingList.clearChecked', { count: checkedCount })}
						</button>
					{/if}
				</div>
			{/if}
		</div>
		{#each groupedItems as [category, items] (category || '__uncategorized')}
			{#if groupedItems.length > 1}
				<div class="category-header">{category ? tRaw('category', category) : t('common.other')}</div>
			{/if}
			<div class="items">
				{#each items as item (item._id)}
					<div
						class="item-drag-row"
						class:dragging={itemDrag.isDragging(item._id!)}
						use:registerItemDragRef={item._id!}
						style:transform={`translateY(${itemDrag.offsetFor(
							item._id!,
							items.map((i) => i._id!)
						)}px)`}
					>
						{#if selectMode}
							<input
								type="checkbox"
								class="select-checkbox"
								checked={selectedIds.has(item._id!)}
								onchange={() => toggleSelected(item._id!)}
								aria-label={t('shoppingList.selectItemAriaLabel', { name: item.name })}
							/>
						{/if}
						<div class="swipe-wrapper">
							<button
								type="button"
								class="swipe-delete-action"
								onclick={() => {
									removingItemId = item._id!;
									itemSwipe.close(item._id!);
								}}
								aria-label={t('shoppingList.deleteItemAriaLabel', { name: item.name })}
							>
								{t('shoppingList.deleteAction')}
							</button>
							<div
								class="item-row"
								class:editing={reorderMode}
								class:dragging={itemSwipe.isDragging(item._id!)}
								style:transform={`translateX(${itemSwipe.offsetFor(item._id!)}px)`}
								style:touch-action={itemDrag.isDragging(item._id!) ? 'none' : 'auto'}
								role="group"
								aria-label={item.name}
								onpointerdown={(e) => rowPointerDown(e, item._id!, items.map((i) => i._id!))}
								onpointermove={(e) => rowPointerMove(e, item._id!, items.map((i) => i._id!))}
								onpointerup={() =>
									rowPointerUp(item._id!, items.map((i) => i._id!), (from, to) =>
										reorderItemsInCategory(category, from, to)
									)}
								onpointercancel={() => rowPointerCancel(item._id!)}
							>
								<input
									type="checkbox"
									checked={item.checked}
									disabled={reorderMode || !writes.allowed}
									onchange={() => handleToggle(item._id!)}
									aria-label={t('shoppingList.checkItemAriaLabel', { name: item.name })}
								/>
								<span class="item-name-wrap">
									<span class="item-name" class:checked={item.checked}>{item.name}</span>
									{#if priceHint(item)}
										<span class="price-hint" class:cheaper={priceHint(item)!.cheaper}>{priceHint(item)!.text}</span>
									{/if}
								</span>
								{#if editingQuantityId === item._id && !selectMode}
									<div class="qty-edit">
										<QuantityStepper
											bind:value={quantityDraft}
											min={1}
											decreaseLabel={t('shoppingList.decreaseQuantity')}
											increaseLabel={t('shoppingList.increaseQuantity')}
											quantityLabel={t('shoppingList.quantityAriaLabel')}
										/>
										<button
											type="button"
											class="qty-done"
											disabled={savingQuantity}
											onclick={() => commitQuantity(item._id!)}
											aria-label={t('shoppingList.confirmQuantity')}
										>
											✓
										</button>
									</div>
								{:else}
									<button
										type="button"
										class="item-qty"
										disabled={selectMode || reorderMode || !writes.allowed}
										onclick={() => startEditQuantity(item)}
										aria-label={t('shoppingList.editQuantityAriaLabel', { name: item.name })}
									>
										{item.quantity}{item.unit ? ` ${tRaw('unit', item.unit)}` : ''}
									</button>
								{/if}
								{#if !features.has('budget')}
									<!-- Prices ship with budget (2.3) -->
								{:else if editingPriceId === item._id && !selectMode}
									<form
										class="price-edit"
										onsubmit={(e) => {
											e.preventDefault();
											commitPrice(item._id!);
										}}
									>
										<input
											type="number"
											inputmode="decimal"
											min="0"
											step="0.01"
											bind:value={priceDraft}
											aria-label={t('cost.priceAria', { name: item.name })}
											use:focusOnMount
										/>
										<button type="submit" class="qty-done" aria-label={t('cost.confirmPrice')}>✓</button>
									</form>
								{:else}
									<button
										type="button"
										class="item-price"
										class:empty={item.price == null}
										disabled={selectMode || reorderMode || !writes.allowed}
										onclick={() => startEditPrice(item)}
										aria-label={t('cost.priceAria', { name: item.name })}
									>
										{item.price != null ? money(lineTotal(item)) : t('cost.addPrice')}
									</button>
								{/if}
								<button
									type="button"
									class="remove"
									hidden={!writes.allowed}
									disabled={reorderMode}
									onclick={() => (removingItemId = item._id!)}
									aria-label={t('shoppingList.removeItemAriaLabel', { name: item.name })}
								>
									×
								</button>
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/each}
	{/if}

	{#if data.instacartEnabled && data.list.items.some((i) => !i.checked)}
		<button type="button" class="instacart-btn" disabled={openingInstacart} onclick={orderOnInstacart}>
			🛒 {openingInstacart ? t('instacart.opening') : t('instacart.order')}
		</button>
	{/if}

	{#if writes.allowed && data.list.items.length > 0}
		<button
			type="button"
			class="save-template-btn"
			onclick={saveAsTemplate}
			disabled={savingTemplate}
		>
			{templateSaved
				? t('shoppingList.templateSaved')
				: savingTemplate
					? t('common.saving')
					: t('shoppingList.saveAsTemplate')}
		</button>
	{/if}

	{#if writes.allowed}
		<div class="danger-zone">
			<button type="button" class="danger-link" onclick={() => (confirmingDeleteList = true)}>
				{t('shoppingList.deleteList')}
			</button>
		</div>
	{/if}
</div>

<!-- STO-110: docked add-item bar. Fixed above the NavBar at rest; rides flush above
	the keyboard when focused (keyboardInset is tracked on both platforms). Hidden while
	the rename / inline-quantity editors hold the keyboard, since those aren't "adding". -->
<form
	class="add-item-form"
	class:hidden={!writes.allowed || editingName || editingQuantityId !== null || editingPriceId !== null || editingBudget || editingStore}
	style:bottom={keyboardInset.current > 0
		? `calc(env(safe-area-inset-bottom) + ${keyboardInset.current}px)`
		: 'calc(env(safe-area-inset-bottom) + 4.75rem)'}
	onsubmit={handleAddItem}
>
	<input
		type="text"
		placeholder={t('shoppingList.itemNamePlaceholder')}
		bind:value={itemName}
		bind:this={itemNameInput}
		required
	/>
	{#if features.has('barcode')}<BarcodeScanButton compact onFound={(p) => (itemName = p.name)} />{/if}
	<QuantityStepper
		bind:value={itemQuantity}
		min={1}
		decreaseLabel={t('shoppingList.decreaseQuantity')}
		increaseLabel={t('shoppingList.increaseQuantity')}
		quantityLabel={t('shoppingList.quantityAriaLabel')}
	/>
	<button type="submit" disabled={adding}>{adding ? t('common.adding') : t('shoppingList.add')}</button>
</form>

<!-- STO-112: Suggestions as a right-edge slide-in list (closed on load). -->
{#if showSuggestions}
	<button
		type="button"
		class="suggestions-backdrop"
		aria-label={t('common.cancel')}
		onclick={() => (showSuggestions = false)}
		transition:fade={{ duration: 150 }}
	></button>
	<aside class="suggestions-panel" transition:fly={{ x: 320, duration: 200 }}>
		<div class="suggestions-panel-head">
			<span>{t('shoppingList.suggestionsLabel')}</span>
			<button
				type="button"
				class="suggestions-panel-close"
				aria-label={t('common.cancel')}
				onclick={() => (showSuggestions = false)}
			>
				×
			</button>
		</div>
		<ul class="suggestions-list">
			{#each data.recentNames as name (name)}
				<li>
					<button
						type="button"
						class="suggestion-item"
						disabled={quickAdding !== null}
						onclick={() => handleQuickAdd(name)}
					>
						<span class="suggestion-name">{name}</span>
						<span class="suggestion-add">{quickAdding === name ? t('common.adding') : '+'}</span>
					</button>
				</li>
			{/each}
		</ul>
	</aside>
{/if}

<ConfirmModal
	open={confirmingClearChecked}
	title={t('shoppingList.clearCheckedTitle')}
	message={t('shoppingList.clearCheckedMessage', { count: checkedCount })}
	confirmLabel={t('shoppingList.clearCheckedConfirm')}
	confirmingLabel={t('shoppingList.removing')}
	cancelLabel={t('common.cancel')}
	confirming={clearingChecked}
	onConfirm={confirmClearChecked}
	onCancel={() => (confirmingClearChecked = false)}
/>

<ConfirmModal
	open={confirmingBulkDelete}
	title={t('shoppingList.removeSelectedTitle')}
	message={t('shoppingList.removeSelectedMessage', { count: selectedIds.size })}
	confirmLabel={t('shoppingList.remove')}
	confirmingLabel={t('shoppingList.removing')}
	cancelLabel={t('common.cancel')}
	confirming={bulkActing}
	onConfirm={confirmBulkDelete}
	onCancel={() => (confirmingBulkDelete = false)}
/>

<ConfirmModal
	open={removingItemId !== null}
	title={t('shoppingList.removeItemTitle')}
	message={t('shoppingList.removeItemMessage', {
		name: data.list.items.find((i) => i._id === removingItemId)?.name ?? ''
	})}
	confirmLabel={t('shoppingList.remove')}
	confirmingLabel={t('shoppingList.removing')}
	cancelLabel={t('common.cancel')}
	onConfirm={confirmRemove}
	onCancel={() => (removingItemId = null)}
/>

<ConfirmModal
	open={confirmingDeleteList}
	title={t('shoppingList.deleteListTitle')}
	message={t('shoppingList.deleteListMessage', { name: data.list.name })}
	confirmLabel={t('shoppingList.deleteList')}
	confirmingLabel={t('common.deleting')}
	cancelLabel={t('common.cancel')}
	confirming={deleting}
	onConfirm={confirmDeleteList}
	onCancel={() => (confirmingDeleteList = false)}
/>

<style>
	.page {
		max-width: 480px;
		margin: 0 auto;
		padding: 1.25rem;
		/* Clear the fixed docked add-item bar (STO-110) so the last rows / danger zone
		   stay scrollable above it. */
		padding-bottom: 9rem;
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}
	.back {
		align-self: flex-start;
		font-size: var(--text-sm);
		color: var(--accent);
		text-decoration: none;
	}
	.title-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.title-row h1 {
		margin: 0;
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.edit-btn {
		border: none;
		background: none;
		color: var(--ink-soft);
		font-size: 1rem;
		cursor: pointer;
		flex: 0 0 auto;
		padding: 0.2rem 0.3rem;
	}
	.rename-form {
		display: flex;
		gap: 0.5rem;
	}
	.rename-form input {
		flex: 1;
		min-width: 0;
	}
	.rename-form button {
		flex: 0 0 auto;
		padding: 0.55rem 0.75rem;
		border-radius: 8px;
		border: none;
		background: var(--accent);
		color: var(--paper-raised);
		font-weight: 600;
		cursor: pointer;
		font-size: 0.85rem;
	}
	.rename-form button.outline {
		border: 1px solid var(--line);
		background: var(--paper-raised);
		color: var(--ink);
	}
	.select-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.select-count {
		font-size: 0.8rem;
		color: var(--ink-soft);
	}
	.select-actions {
		display: flex;
		gap: 0.5rem;
	}
	.select-action {
		font-size: var(--text-sm);
		padding: 0.4rem 0.7rem;
		border-radius: 8px;
		border: none;
		background: var(--accent);
		color: var(--paper-raised);
		font-weight: 600;
		cursor: pointer;
	}
	.select-action:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.select-action.danger {
		background: var(--bad);
	}
	.select-action.outline {
		border: 1px solid var(--line);
		background: var(--paper-raised);
		color: var(--ink);
	}
	.select-checkbox {
		flex: 0 0 auto;
		width: 2.2rem;
		height: 2.2rem;
	}
	.category-header {
		position: sticky;
		top: 0;
		z-index: 2;
		background: var(--paper);
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--ink-soft);
		margin-top: 0.6rem;
		padding: 0.3rem 0;
	}
	.category-header:first-of-type {
		margin-top: 0;
	}
	.items {
		display: flex;
		flex-direction: column;
	}
	.item-drag-row {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		transition: transform 0.2s ease;
	}
	.item-drag-row.dragging {
		z-index: 10;
		transition: none;
		cursor: grabbing;
	}
	.swipe-wrapper {
		flex: 1;
		min-width: 0;
		position: relative;
		overflow: hidden;
	}
	.swipe-delete-action {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		width: 76px;
		border: none;
		background: var(--bad);
		color: var(--paper-raised);
		font-weight: 600;
		font-size: 0.85rem;
		cursor: pointer;
	}
	.item-row {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--line);
		background: var(--paper);
		touch-action: pan-y;
		transition: transform 0.15s ease;
	}
	.item-row.editing {
		background: var(--accent-soft);
		cursor: grab;
	}
	.item-row.dragging {
		transition: none;
	}
	.item-row:active {
		opacity: 0.85;
	}
	.item-name-wrap {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.price-hint {
		font-size: var(--text-xs);
		color: var(--ink-soft);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.price-hint.cheaper {
		color: var(--good);
		font-weight: 600;
	}
	.store-row {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: var(--text-sm);
	}
	.store-label {
		color: var(--ink-soft);
	}
	.store-btn {
		border: none;
		background: none;
		color: var(--accent);
		font: inherit;
		cursor: pointer;
		padding: 0;
		text-decoration: underline dotted;
	}
	.store-edit {
		display: flex;
		gap: 0.25rem;
		flex: 1;
	}
	.store-edit input {
		flex: 1;
		min-width: 0;
		padding: 0.3rem 0.45rem;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--paper-raised);
		color: var(--ink);
		font: inherit;
	}
	.store-edit button {
		border: none;
		border-radius: 6px;
		background: var(--accent);
		color: var(--paper-raised);
		padding: 0 0.55rem;
		cursor: pointer;
	}
	.item-name {
		flex: 1;
		min-width: 0;
		font-size: var(--text-base);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.item-name.checked {
		color: var(--ink-soft);
		text-decoration: line-through;
	}
	.item-qty {
		border: none;
		background: none;
		padding: 0.2rem 0.4rem;
		border-radius: 6px;
		font-size: 0.85rem;
		color: var(--ink-soft);
		font-variant-numeric: tabular-nums;
		cursor: pointer;
	}
	.instacart-btn {
		border: none;
		border-radius: 10px;
		background: #0aad0a;
		color: #fff;
		font: inherit;
		font-weight: 700;
		padding: 0.65rem;
		cursor: pointer;
	}
	.item-price {
		border: none;
		background: none;
		padding: 0.2rem 0.3rem;
		border-radius: 6px;
		font: inherit;
		font-size: 0.8rem;
		color: var(--ink);
		font-variant-numeric: tabular-nums;
		cursor: pointer;
	}
	.item-price.empty {
		color: var(--ink-soft);
		opacity: 0.6;
	}
	.price-edit {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.price-edit input,
	.budget-edit input {
		width: 4.5rem;
		padding: 0.25rem 0.35rem;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--paper-raised);
		color: var(--ink);
		font: inherit;
		font-size: 0.85rem;
	}
	.cost-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
		font-size: var(--text-sm);
	}
	.cost-totals {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.6rem;
		font-variant-numeric: tabular-nums;
	}
	.cost-bar .muted {
		color: var(--ink-soft);
		font-size: var(--text-xs);
	}
	.budget {
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--paper-raised);
		color: var(--good);
		font: inherit;
		font-size: var(--text-xs);
		padding: 0.25rem 0.6rem;
		cursor: pointer;
	}
	.budget.over {
		color: var(--bad);
		border-color: var(--bad);
	}
	.budget-edit {
		display: flex;
		gap: 0.25rem;
	}
	.budget-edit button {
		border: none;
		border-radius: 6px;
		background: var(--accent);
		color: var(--paper-raised);
		cursor: pointer;
		padding: 0 0.5rem;
	}
	.item-qty:disabled {
		cursor: default;
	}
	.qty-edit {
		display: flex;
		align-items: center;
		gap: 0.3rem;
	}
	.qty-edit :global(.stepper) {
		/* Was a fixed 6.5rem, which left ~1.7rem for the number input after the two
		   2.4rem step buttons — clipped anything past 2 digits (STO-111). Size to
		   content instead; QuantityStepper's input carries its own min-width floor. */
		width: auto;
		flex: 0 0 auto;
	}
	.qty-done {
		flex: 0 0 auto;
		width: 1.8rem;
		height: 1.8rem;
		border: none;
		border-radius: 6px;
		background: var(--accent);
		color: var(--paper-raised);
		font-weight: 700;
		cursor: pointer;
	}
	.qty-done:disabled {
		opacity: 0.6;
		cursor: default;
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
	/* STO-112: "Suggestions" is a pill trigger above the list that opens a right-edge
	   slide-in list panel. Closed on load. */
	.suggestions-trigger {
		align-self: flex-start;
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 0.35rem 0.8rem;
		background: var(--paper-raised);
		color: var(--ink);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
	}
	.suggestions-count {
		background: var(--accent-soft);
		color: var(--accent);
		border-radius: 999px;
		padding: 0 0.4rem;
		font-size: var(--text-xs);
		font-weight: 700;
	}
	.suggestions-backdrop {
		position: fixed;
		inset: 0;
		z-index: 60;
		border: none;
		background: rgba(0, 0, 0, 0.4);
		cursor: pointer;
	}
	.suggestions-panel {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 61;
		width: min(320px, 85vw);
		display: flex;
		flex-direction: column;
		background: var(--paper-raised);
		border-left: 1px solid var(--line);
		box-shadow: -8px 0 24px -12px rgba(0, 0, 0, 0.35);
		padding-top: env(safe-area-inset-top);
		padding-bottom: env(safe-area-inset-bottom);
	}
	.suggestions-panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.9rem 1rem;
		border-bottom: 1px solid var(--line);
		font-weight: 600;
	}
	.suggestions-panel-close {
		border: none;
		background: none;
		color: var(--ink-soft);
		font-size: 1.4rem;
		line-height: 1;
		cursor: pointer;
		padding: 0 0.3rem;
	}
	.suggestions-list {
		list-style: none;
		margin: 0;
		padding: 0;
		flex: 1;
		overflow-y: auto;
	}
	.suggestion-item {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		border: none;
		border-bottom: 1px solid var(--line);
		background: none;
		color: var(--ink);
		font-size: var(--text-base);
		text-align: left;
		padding: 0.75rem 1rem;
		cursor: pointer;
	}
	.suggestion-item:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.suggestion-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.suggestion-add {
		flex: 0 0 auto;
		color: var(--accent);
		font-weight: 700;
	}
	.add-item-form {
		position: fixed;
		left: 0;
		right: 0;
		z-index: 50;
		display: flex;
		gap: 0.5rem;
		max-width: 480px;
		margin: 0 auto;
		padding: 0.6rem 1.25rem;
		background: var(--paper-raised);
		border-top: 1px solid var(--line);
		transition: bottom 0.18s ease;
	}
	.add-item-form.hidden {
		display: none;
	}
	.add-item-form input[type='text'] {
		flex: 2;
		min-width: 0;
	}
	.add-item-form :global(.stepper) {
		flex: 1;
		min-width: 0;
	}
	input {
		padding: 0.55rem 0.65rem;
		border: 1px solid var(--line);
		border-radius: 8px;
		font-size: 1rem;
		background: var(--paper-raised);
		color: var(--ink);
	}
	.add-item-form button {
		padding: 0.55rem 0.9rem;
		border-radius: 8px;
		border: none;
		background: var(--accent);
		color: var(--paper-raised);
		font-weight: 600;
		cursor: pointer;
		flex: 0 0 auto;
	}
	.save-template-btn {
		align-self: flex-start;
		border: 1px solid var(--line);
		border-radius: 8px;
		padding: 0.45rem 0.8rem;
		font-size: 0.85rem;
		background: var(--paper-raised);
		color: var(--ink);
		cursor: pointer;
	}
	.save-template-btn:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.danger-zone {
		margin-top: 1.5rem;
		padding-top: 1.25rem;
		border-top: 1px solid var(--line);
		display: flex;
	}
	.danger-link {
		align-self: flex-start;
		border: none;
		border-radius: 8px;
		background: var(--bad);
		color: var(--paper-raised);
		font-size: var(--text-sm);
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
		padding: 0.55rem 0.9rem;
	}
</style>
