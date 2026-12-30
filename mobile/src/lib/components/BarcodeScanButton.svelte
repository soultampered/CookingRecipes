<script lang="ts">
	import { lookupBarcode, type BarcodeProduct } from '#lib/api/barcode.ts';
	import { ApiError } from '#lib/api/client.ts';
	import { toast } from '#lib/state/toast.svelte.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { decodeBarcode } from '#lib/utils/barcode.ts';

	// Photo → decode → Open Food Facts → onFound. Typed-code fallback.
	let { onFound, compact = false }: { onFound: (p: BarcodeProduct) => void; compact?: boolean } = $props();

	let open = $state(false);
	let busy = $state(false);
	let typed = $state('');
	let input: HTMLInputElement | undefined = $state();
	let root: HTMLDivElement | undefined = $state();

	// Outside tap or Escape closes it, as in PalettePicker (STO-145). The trigger and the
	// hidden file input are inside root, so neither counts as outside.
	$effect(() => {
		if (!open) return;
		const onOutside = (e: PointerEvent) => {
			if (root && !root.contains(e.target as Node)) open = false;
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') open = false;
		};
		document.addEventListener('pointerdown', onOutside);
		document.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('pointerdown', onOutside);
			document.removeEventListener('keydown', onKey);
		};
	});

	async function lookup(code: string) {
		try {
			const product = await lookupBarcode(code);
			toast.push(t('barcode.found', { name: product.name }), 'info');
			onFound(product);
			open = false;
			typed = '';
		} catch (err) {
			toast.push(
				err instanceof ApiError && err.status === 404
					? t('barcode.notFound', { code })
					: err instanceof ApiError
						? err.message
						: t('barcode.notRead')
			);
		}
	}

	async function onPhoto(e: Event) {
		const file = (e.target as HTMLInputElement).files?.[0];
		(e.target as HTMLInputElement).value = '';
		if (!file) return;
		busy = true;
		try {
			const code = await decodeBarcode(file);
			if (!code) toast.push(t('barcode.notRead'));
			else await lookup(code);
		} finally {
			busy = false;
		}
	}

	async function onTyped(e: SubmitEvent) {
		e.preventDefault();
		const code = typed.replace(/\D/g, '');
		if (!code) return;
		busy = true;
		await lookup(code);
		busy = false;
	}
</script>

<div class="scan" bind:this={root}>
	<button
		type="button"
		class={['trigger', { compact }]}
		aria-label={t('barcode.scanAria')}
		aria-expanded={open}
		onclick={() => (open = !open)}
	>
		{compact ? '▥' : `▥ ${t('barcode.scan')}`}
	</button>
	{#if open}
		<div class="pop">
			<button type="button" class="take" disabled={busy} onclick={() => input?.click()}>
				{busy ? t('barcode.reading') : t('barcode.scan')}
			</button>
			<form onsubmit={onTyped}>
				<input type="text" inputmode="numeric" placeholder={t('barcode.typeIt')} bind:value={typed} maxlength="14" />
				<button type="submit" disabled={busy || !typed.trim()}>{t('barcode.lookup')}</button>
			</form>
		</div>
	{/if}
	<input bind:this={input} type="file" accept="image/*" capture="environment" hidden onchange={onPhoto} />
</div>

<style>
	.scan {
		position: relative;
	}
	.trigger {
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--paper-raised);
		color: var(--ink);
		font: inherit;
		font-size: var(--text-sm);
		padding: 0.4rem 0.6rem;
		cursor: pointer;
		white-space: nowrap;
	}
	.trigger.compact {
		padding: 0.4rem 0.55rem;
		font-size: 1rem;
	}
	.pop {
		position: absolute;
		z-index: 60;
		bottom: calc(100% + 6px);
		right: 0;
		width: 240px;
		padding: 0.6rem;
		background: var(--paper-raised);
		border: 1px solid var(--line);
		border-radius: 10px;
		box-shadow: 0 10px 24px -8px rgba(0, 0, 0, 0.35);
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}
	.take {
		border: none;
		border-radius: 8px;
		background: var(--accent);
		color: var(--paper-raised);
		font: inherit;
		font-weight: 600;
		padding: 0.5rem;
		cursor: pointer;
	}
	form {
		display: flex;
		gap: 0.3rem;
	}
	form input {
		flex: 1;
		min-width: 0;
		padding: 0.4rem 0.5rem;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--paper);
		color: var(--ink);
		font: inherit;
		font-size: max(16px, var(--text-base));
	}
	form button {
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--paper);
		color: var(--ink);
		font: inherit;
		font-size: var(--text-xs);
		cursor: pointer;
	}
</style>
