<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { t } from '$lib/i18n/index.svelte';

	let offline = $derived(page.error?.code === 'OFFLINE');
	let retrying = $state(false);

	async function retry() {
		if (retrying) return;
		retrying = true;
		try {
			await goto(page.url.pathname + page.url.search, { invalidateAll: true, replaceState: true });
		} finally {
			retrying = false;
		}
	}

	// STO-165: reload by itself once the connection is back.
	$effect(() => {
		if (!offline) return;
		window.addEventListener('online', retry);
		return () => window.removeEventListener('online', retry);
	});
</script>

<div class="error-page">
	{#if offline}
		<h1>{t('error.offlineTitle')}</h1>
		<p>{t('error.offline')}</p>
		<button type="button" class="primary" onclick={retry} disabled={retrying}>{t('error.tryAgain')}</button>
	{:else}
		<h1>{t('error.title')}</h1>
		<p>{page.error?.message ?? t('error.fallback')}</p>
	{/if}
	<!-- goto, not a plain link: a full page load on the web build drops the in-memory session. -->
	<button type="button" class="link" onclick={() => goto('/recipes')}>{t('error.backToRecipes')}</button>
</div>

<style>
	.error-page {
		max-width: 360px;
		margin: 3rem auto;
		padding: 0 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		text-align: center;
	}
	p {
		color: var(--ink-soft);
		font-size: 0.9rem;
	}
	.primary {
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
	.link {
		min-height: 44px;
		border: none;
		background: none;
		color: var(--accent);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
</style>
