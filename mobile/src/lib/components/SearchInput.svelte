<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.ts';

	// STO-153: search field with its own clear (×); the native one doesn't show in the WebViews.
	let {
		value = $bindable(''),
		placeholder,
		ariaLabel
	}: { value?: string; placeholder?: string; ariaLabel?: string } = $props();

	let input = $state<HTMLInputElement>();

	function clear() {
		value = '';
		input?.focus();
	}
</script>

<div class="search">
	<input
		bind:this={input}
		type="search"
		{placeholder}
		aria-label={ariaLabel ?? placeholder}
		bind:value
		onkeydown={(e) => {
			if (e.key === 'Escape' && value) {
				e.preventDefault();
				clear();
			}
		}}
	/>
	{#if value}
		<!-- pointerdown: keep focus (and the keyboard) on the input. -->
		<button
			type="button"
			class="clear"
			aria-label={t('common.clearSearch')}
			onpointerdown={(e) => e.preventDefault()}
			onclick={clear}
		>
			<span aria-hidden="true">×</span>
		</button>
	{/if}
</div>

<style>
	.search {
		position: relative;
	}
	input {
		width: 100%;
		padding: 0.55rem 2.75rem 0.55rem 0.7rem;
		border: 1px solid var(--line);
		border-radius: 8px;
		font: inherit;
		/* 16px floor: iOS zooms into smaller focused fields (STO-144). */
		font-size: max(16px, var(--search-font-size, var(--text-base)));
		background: var(--search-bg, var(--paper-raised));
		color: var(--ink);
	}
	input::-webkit-search-cancel-button {
		-webkit-appearance: none;
		appearance: none;
	}
	.clear {
		position: absolute;
		top: 50%;
		right: 0;
		transform: translateY(-50%);
		width: 44px;
		height: 44px;
		display: flex;
		align-items: center;
		justify-content: center;
		border: none;
		background: none;
		padding: 0;
		cursor: pointer;
	}
	.clear span {
		width: 1.1rem;
		height: 1.1rem;
		border-radius: 50%;
		background: var(--line);
		color: var(--ink-soft);
		font-size: 0.85rem;
		line-height: 1.1rem;
		text-align: center;
	}
</style>
