<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.ts';
	import type { ImportSummary } from '#lib/state/importSummary.svelte.ts';

	// STO-154: optional, never blocks saving. Collapsed by default; ✕ undoes one new item.
	let {
		summary,
		onRemove
	}: { summary: ImportSummary; onRemove: (item: { _id: string; name: string }) => Promise<void> } = $props();

	let open = $state(false);
	let removing = $state<string | null>(null);

	async function remove(item: { _id: string; name: string }) {
		removing = item._id;
		try {
			await onRemove(item);
		} finally {
			removing = null;
		}
	}
</script>

<div class="import-summary">
	{#if summary.created.length}
		<button type="button" class="toggle" aria-expanded={open} onclick={() => (open = !open)}>
			{t('import.createdItems', { count: summary.created.length })}
			<span aria-hidden="true">{open ? '▾' : '▸'}</span>
		</button>
		{#if open}
			<ul>
				{#each summary.created as item (item._id)}
					<li>
						<span>{item.name}</span>
						<button
							type="button"
							class="remove"
							aria-label={t('import.removeItem', { name: item.name })}
							disabled={removing !== null}
							onclick={() => remove(item)}>×</button
						>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
	{#if summary.notAdded.length}
		<p class="not-added">{t('import.notAdded', { lines: summary.notAdded.join(', ') })}</p>
	{/if}
</div>

<style>
	.import-summary {
		margin-bottom: 0.75rem;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--line);
		border-radius: 8px;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.toggle {
		border: none;
		background: none;
		padding: 0.25rem 0;
		font: inherit;
		color: inherit;
		cursor: pointer;
		text-align: left;
	}
	ul {
		list-style: none;
		margin: 0.25rem 0 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		color: var(--ink);
	}
	.remove {
		min-width: 44px;
		min-height: 44px;
		border: none;
		background: none;
		color: var(--bad);
		font-size: 1.1rem;
		cursor: pointer;
	}
	.not-added {
		margin: 0.25rem 0 0;
	}
</style>
