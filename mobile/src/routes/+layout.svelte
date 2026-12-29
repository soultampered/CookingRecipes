<script lang="ts">
	import '../app.css';
	import NavBar from '#lib/components/NavBar.svelte';
	import Toast from '#lib/components/Toast.svelte';
	import { page, navigating } from '$app/state';
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { App as CapacitorApp } from '@capacitor/app';
	import { Capacitor } from '@capacitor/core';
	import { fade } from 'svelte/transition';
	import { theme } from '#lib/state/theme.svelte.ts';
	import { categoryOrder } from '#lib/state/categoryOrder.svelte.ts';
	import { shoppingListOrder } from '#lib/state/shoppingListOrder.svelte.ts';
	import { shoppingListTemplates } from '#lib/state/shoppingListTemplates.svelte.ts';
	import { inventoryOrder } from '#lib/state/inventoryOrder.svelte.ts';
	import { inventorySortMode } from '#lib/state/inventorySortMode.svelte.ts';
	import { recipeOrder } from '#lib/state/recipeOrder.svelte.ts';
	import { recipeViewMode } from '#lib/state/recipeViewMode.svelte.ts';
	import { expirySettings } from '#lib/state/expirySettings.svelte.ts';
	import { unitSystem } from '#lib/state/unitSystem.svelte.ts';
	import { textScale } from '#lib/state/textScale.svelte.ts';
	import { keyboardInset } from '#lib/state/keyboardInset.svelte.ts';
	import { online } from '#lib/state/online.svelte.ts';
	import { revealFocused } from '#lib/utils/revealFocused.ts';
	import { locale, t } from '#lib/i18n/index.svelte.ts';
	import { onboarding } from '#lib/state/onboarding.svelte.ts';
	import SkeletonList from '#lib/components/SkeletonList.svelte';
	import { session } from '#lib/state/session.svelte.ts';
	import { features } from '#lib/state/features.svelte.ts';

	let { children } = $props();

	onMount(() => {
		// The boot splash in app.html is static HTML shown while the root load() blocks on
		// session restore — remove it now that the app has actually mounted and rendered.
		document.getElementById('boot-splash')?.remove();

		theme.restore();
		categoryOrder.restore();
		shoppingListOrder.restore();
		shoppingListTemplates.restore();
		inventoryOrder.restore();
		inventorySortMode.restore();
		recipeOrder.restore();
		recipeViewMode.restore();
		expirySettings.restore();
		unitSystem.restore();
		textScale.restore();
		locale.restore();
		onboarding.restore();

		// Deep links + hardware back are native-only.
		if (!Capacitor.isNativePlatform()) {
			return keyboardInset.watch();
		}

		// STO-74: the home-screen widget is a static deep link (no native data/auth access
		// of its own — see ShoppingListWidget's design note) into stokpot://widget-quick-add.
		// Custom URL schemes parse the part after `scheme://` as `host`, not `pathname`.
		const urlOpenHandle = CapacitorApp.addListener('appUrlOpen', (event) => {
			const url = new URL(event.url);
			if (url.host === 'widget-quick-add' || url.pathname === '/widget-quick-add') {
				goto('/shopping-lists?quickAdd=1');
			}
		});

		// STO-76: Android's hardware back button. window.history.back() triggers the same
		// popstate SvelteKit's client router already listens for, so link clicks, goto(), and
		// this all funnel through the same beforeNavigate — including unsavedChangesGuard's
		// discard-changes prompt (STO-95), which cancels the navigation like it would for any
		// other back trigger. canGoBack reflects the WebView's real history, which already
		// includes every client-side route change (pushState), not just full page loads.
		const backButtonHandle = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
			if (canGoBack) window.history.back();
			else CapacitorApp.exitApp();
		});

		// The CSS-level html/body scroll-lock (app.css) stops the *page* from ever
		// scrolling, but iOS's automatic keyboard avoidance repositions the WKWebView's
		// native UIScrollView content offset directly at the OS layer — that bypasses CSS
		// entirely, which is why the nav bar could still drift after the keyboard dismissed.
		// Disabling the webview's own scroll natively closes that gap; keyboardInset.watch()
		// does that and tracks the live keyboard height so fixed/padded UI can stay clear of it.
		const stopKeyboardWatch = keyboardInset.watch();

		// Flags can flip while backgrounded.
		const resumeHandle = CapacitorApp.addListener('resume', () => {
			if (session.user) features.refresh();
		});

		return () => {
			resumeHandle.then((h) => h.remove());
			urlOpenHandle.then((h) => h.remove());
			backButtonHandle.then((h) => h.remove());
			stopKeyboardWatch();
		};
	});

	// STO-151: keep the focused field above the keyboard.
	let mainEl = $state<HTMLElement>();
	let focusReveal: ReturnType<typeof revealFocused> | undefined;
	$effect(() => {
		if (!mainEl) return;
		const r = revealFocused(mainEl, () => keyboardInset.current);
		focusReveal = r;
		return () => {
			r.destroy();
			focusReveal = undefined;
		};
	});
	// Keyboard opened (or changed height): reveal whatever has focus.
	$effect(() => {
		if (keyboardInset.current > 0) focusReveal?.revealSoon();
	});

	// Flags are per user: load on sign-in, drop on sign-out.
	$effect(() => {
		if (session.user?._id) features.refresh();
		else features.clear();
	});

	// Web is view-only until webEditing (2.6).
	let webReadOnly = $derived(!Capacitor.isNativePlatform() && !!session.user && !features.has('webEditing'));

	// The view-only web can't save: send create/edit URLs back to the parent.
	$effect(() => {
		const path = page.url.pathname;
		if (!webReadOnly || !features.loaded || !/\/(new|edit)$/.test(path)) return;
		// Inventory items have no page of their own: go to the list.
		goto(path.startsWith('/inventory') ? '/inventory' : path.replace(/\/(new|edit)$/, ''), { replace: true });
	});

	const noNavRoutes = ['/', '/welcome', '/verify-email', '/forgot-password'];
	let showNav = $derived(!noNavRoutes.includes(page.url.pathname));

	// STO-15's boot splash only covers first launch — this is the equivalent signal for
	// in-app navigation (e.g. into a recipe detail with a slow load). Debounced so a fast
	// navigation never flashes it.
	let showNavProgress = $state(false);
	$effect(() => {
		if (navigating.to) {
			const timer = setTimeout(() => (showNavProgress = true), 150);
			return () => {
				clearTimeout(timer);
				showNavProgress = false;
			};
		}
		showNavProgress = false;
	});

	// STO-60: the three collection screens have an obvious list shape, so a matching
	// skeleton reads better than the generic top progress bar alone while their data loads.
	const listSkeletonRoutes = new Set(['/recipes', '/inventory', '/shopping-lists']);
	let showListSkeleton = $derived(
		showNavProgress && listSkeletonRoutes.has(navigating.to?.route.id ?? '')
	);
</script>


{#if showNavProgress}
	<div class="nav-progress" aria-hidden="true"></div>
{/if}

<div class="app-shell">
	<main bind:this={mainEl} style:padding-bottom="{keyboardInset.current}px">
		{#if !online.current}
			<p class="offline-banner" role="status">{t('offline.banner')}</p>
		{/if}
		{#if webReadOnly}
			<p class="web-readonly" role="status">{t('web.readOnly')}</p>
		{/if}
		{#if showListSkeleton}
			<div class="skeleton-overlay" in:fade={{ duration: 100 }}>
				<SkeletonList />
			</div>
		{/if}
		{#key page.url.pathname}
			<div class="page-transition" in:fade={{ duration: 130 }}>
				{@render children()}
			</div>
		{/key}
	</main>

	{#if showNav}
		<NavBar />
	{/if}
</div>

<Toast />

<style>
	.offline-banner {
		margin: 0;
		padding: 0.5rem 1rem;
		background: var(--ink);
		color: var(--paper);
		font-size: var(--text-sm);
		text-align: center;
	}
	.web-readonly {
		margin: 0;
		padding: 0.5rem 1rem;
		background: var(--warn-soft);
		color: var(--ink);
		font-size: var(--text-sm);
		text-align: center;
	}
	.app-shell {
		/* The nav bar used to be `position: fixed`, which iOS/WKWebView can leave visually
		   displaced after the on-screen keyboard dismisses (a well-documented WebKit quirk —
		   the visual viewport and the layout viewport fixed-position is computed against can
		   desync, and it doesn't reliably reset). Structuring the nav as a normal flex-column
		   sibling of the scrollable content area — instead of floating it relative to the
		   viewport — sidesteps the whole bug category: it's never "fixed" to anything that can
		   desync in the first place. */
		height: 100vh;
		height: 100dvh;
		display: flex;
		flex-direction: column;
		/* Keeps content clear of the notch/Dynamic Island/status bar on every screen — the
		   WKWebView draws edge-to-edge, so without this, headers render straight under it. */
		padding-top: env(safe-area-inset-top);
	}
	main {
		position: relative;
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		-webkit-overflow-scrolling: touch;
		transition: padding-bottom 0.25s ease;
	}
	.skeleton-overlay {
		position: absolute;
		inset: 0;
		z-index: 5;
		background: var(--paper);
	}
	.nav-progress {
		position: fixed;
		top: env(safe-area-inset-top);
		left: 0;
		right: 0;
		height: 3px;
		overflow: hidden;
		z-index: 200;
		background: transparent;
		pointer-events: none;
	}
	.nav-progress::after {
		content: '';
		position: absolute;
		top: 0;
		left: -30%;
		width: 30%;
		height: 100%;
		background: var(--accent);
		animation: nav-progress-slide 1s ease-in-out infinite;
	}
	@keyframes nav-progress-slide {
		0% {
			left: -30%;
		}
		100% {
			left: 100%;
		}
	}
	/* Desktop: sidebar nav instead of the bottom tab bar. */
	@media (min-width: 900px) {
		.app-shell {
			flex-direction: row;
		}
		.app-shell :global(nav) {
			order: -1;
		}
		main {
			flex: 1;
		}
	}
</style>
