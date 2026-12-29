<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fly, fade } from 'svelte/transition';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { keyboardInset } from '#lib/state/keyboardInset.svelte.ts';
	import { portal } from '#lib/utils/portal.ts';
	import { lockMainScroll } from '#lib/utils/scrollLock.ts';

	// STO-147: header and actions stay put; only the body scrolls.
	let {
		onClose,
		header,
		children,
		footer
	}: { onClose: () => void; header: Snippet; children: Snippet; footer: Snippet } = $props();

	let body = $state<HTMLElement>();

	// Keep a focused field in the body visible once the keyboard has settled.
	function revealInBody(el: Element | null = document.activeElement) {
		setTimeout(() => {
			if (el instanceof HTMLElement && body?.contains(el)) el.scrollIntoView({ block: 'nearest' });
		}, 260);
	}
	$effect(() => {
		if (keyboardInset.current > 0) revealInBody();
	});
</script>

<button
	type="button"
	class="backdrop"
	aria-label={t('common.cancel')}
	onclick={onClose}
	{@attach portal}
	transition:fade={{ duration: 150 }}
></button>
<div
	class={['sheet', { keyboard: keyboardInset.current > 0 }]}
	role="dialog"
	aria-modal="true"
	style:--kb="{keyboardInset.current}px"
	{@attach portal}
	{@attach lockMainScroll}
	transition:fly={{ y: 400, duration: 220 }}
>
	<div class="head">{@render header()}</div>
	<div class="body" bind:this={body} onfocusin={(e) => revealInBody(e.target as Element)}>{@render children()}</div>
	<div class="foot">{@render footer()}</div>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 90;
		border: none;
		background: rgba(0, 0, 0, 0.45);
		touch-action: none;
	}
	.sheet {
		position: fixed;
		left: 0;
		right: 0;
		bottom: var(--kb);
		z-index: 95;
		max-width: 560px;
		margin: 0 auto;
		max-height: calc(100vh - var(--kb) - 1rem);
		max-height: calc(100dvh - env(safe-area-inset-top) - var(--kb) - 1rem);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		background: var(--paper-raised);
		border-radius: 16px 16px 0 0;
	}
	.head {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
		padding: 1.1rem 1.1rem 0.7rem;
	}
	.body {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		-webkit-overflow-scrolling: touch;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
		padding: 0 1.1rem;
	}
	.foot {
		flex: none;
		padding: 0.7rem 1.1rem calc(1.1rem + env(safe-area-inset-bottom));
	}
	/* The keyboard covers the home-indicator area. */
	.sheet.keyboard .foot {
		padding-bottom: 1.1rem;
	}
</style>
