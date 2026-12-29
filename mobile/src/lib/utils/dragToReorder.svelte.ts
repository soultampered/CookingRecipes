import { hapticLight } from '#lib/utils/haptics.ts';

// HTML5 native drag-and-drop (`draggable`, dragstart/dragover/drop) has effectively no
// support for touch input in iOS WKWebView or Android's Chromium-based WebView — the two
// environments this app ever actually runs in as a Capacitor app — so this is a hand-rolled
// pointer-events implementation, in the same spirit as swipeToDelete.svelte.ts (STO-105) but
// for vertical reordering instead of a horizontal reveal.
//
// The dragged row's own position in the backing array is NEVER touched mid-drag — only once,
// on release. Two earlier versions got this wrong:
//   1. Resolving the reorder only on release, with no live feedback: the only thing visibly
//      moving during the drag was the held row itself, siblings stayed static — looked broken.
//   2. Live-reordering the array on every pointermove (via a live index resolved by
//      re-querying sibling getBoundingClientRect()): this fixed the previous problem but broke
//      the drag itself. The dragged row's transform is a raw 1:1 pointer-offset delta, which
//      is only valid as long as the row's own *natural* (untransformed) position never moves.
//      Reordering the array moves it to a new index in the keyed {#each} every time a sibling
//      is crossed — its natural position jumps by ~one row height with nothing to compensate,
//      so the held row visually jumped ahead of the pointer on every crossing, compounding
//      over a longer drag ("moves faster than my thumb").
//
// This version gets both right by never moving the dragged row's array position during the
// drag at all: `offsetFor` returns the raw pointer delta for the dragged row (always valid,
// since its natural position is frozen for the whole gesture) and a computed ±one-row-height
// shift for whichever siblings currently sit between the drag's start and live target index
// (open a gap without reordering anything). The real splice only happens once, in the
// onReorder callback fired from onPointerUp.
//
// STO-114: now bound to the whole row instead of a grip-icon button, so a press only
// promotes to a drag after HOLD_DELAY ms within JITTER_TOLERANCE px ("long-press to
// reorder"). touch-action stays default until promotion, so scrolling still works.
//
// Rows that also run swipeToDelete.svelte.ts pass `onHorizontalReject`: fired once if a
// pending press is abandoned by horizontal movement, so the caller can hand that event to
// swipeToDelete instead of both gestures racing the same touch.
// STO-115: 350ms felt too long to hold before it armed. Cut to 150ms.
const HOLD_DELAY = 150;
const JITTER_TOLERANCE = 20;
// Excludes `a` on purpose — several rows use an anchor as the whole row's tap target
// (RecipeCard, row-links), so excluding it would leave nothing to grab. No native
// long-press-link menu to protect anyway; this only ever runs in a Capacitor WebView.
const INTERACTIVE_SELECTOR = 'input, textarea, select, button, [contenteditable="true"], [role="button"]';

export function dragToReorder() {
	let draggingId = $state<string | null>(null);
	let dragOffsetY = $state(0);
	let startY = 0;
	let startX = 0;
	let startIndex = 0;
	let targetIndex = $state(0);
	let rowSize = 0;
	let pendingId: string | null = null;
	let holdTimer: ReturnType<typeof setTimeout> | null = null;
	let onHorizontalReject: ((e: PointerEvent) => void) | null = null;
	const refs = new Map<string, HTMLElement>();
	let unguard: (() => void) | null = null;

	// STO-152: touch-action is read once at touchstart, so flipping it to 'none' after
	// promotion can't stop the WebView taking the pan. A non-passive touchmove can. Also
	// no text selection / callout while holding or dragging.
	function guard(el: HTMLElement) {
		unguard?.();
		const block = (e: Event) => {
			if (pendingId || draggingId) e.preventDefault();
		};
		const blockPan = (e: TouchEvent) => {
			if (draggingId && e.cancelable) e.preventDefault();
		};
		el.addEventListener('touchmove', blockPan, { passive: false });
		el.addEventListener('selectstart', block);
		el.addEventListener('contextmenu', block);
		unguard = () => {
			el.removeEventListener('touchmove', blockPan);
			el.removeEventListener('selectstart', block);
			el.removeEventListener('contextmenu', block);
			unguard = null;
		};
	}

	function registerRef(id: string, el: HTMLElement | null) {
		if (el) refs.set(id, el);
		else refs.delete(id);
	}

	function isDragging(id: string): boolean {
		return draggingId === id;
	}

	function offsetFor(id: string, orderedIds: string[]): number {
		if (draggingId === id) return dragOffsetY;
		if (!draggingId) return 0;
		const index = orderedIds.indexOf(id);
		if (index < 0) return 0;
		if (startIndex < targetIndex && index > startIndex && index <= targetIndex) return -rowSize;
		if (startIndex > targetIndex && index < startIndex && index >= targetIndex) return rowSize;
		return 0;
	}

	function promote(id: string, orderedIds: string[]) {
		holdTimer = null;
		if (pendingId !== id) return;
		pendingId = null;
		const el = refs.get(id);
		if (!el) return;
		draggingId = id;
		// Let the user feel it engage, and drop any selection the hold started.
		hapticLight();
		window.getSelection()?.removeAllRanges();
		startIndex = orderedIds.indexOf(id);
		targetIndex = startIndex;

		const rect = el.getBoundingClientRect();
		const nextId = orderedIds[startIndex + 1];
		const nextEl = nextId ? refs.get(nextId) : undefined;
		const prevId = orderedIds[startIndex - 1];
		const prevEl = prevId ? refs.get(prevId) : undefined;
		// Row spacing (this row to its immediate next/previous sibling), measured once —
		// re-measuring on every move would reintroduce the same class of instability the drag
		// composable used to have before this rewrite.
		rowSize = nextEl
			? nextEl.getBoundingClientRect().top - rect.top
			: prevEl
				? rect.top - prevEl.getBoundingClientRect().top
				: 0;
	}

	function onPointerDown(
		e: PointerEvent,
		id: string,
		orderedIds: string[],
		onReject?: (e: PointerEvent) => void
	) {
		const el = refs.get(id);
		if (!el) return;
		if (e.target instanceof Element && e.target.closest(INTERACTIVE_SELECTOR)) return;
		// PullToRefresh listens for pointerdown on an ancestor and arms itself on any vertical
		// drag from scrollTop 0 — without this it races a reorder drag on the top row.
		e.stopPropagation();
		pendingId = id;
		startY = e.clientY;
		startX = e.clientX;
		dragOffsetY = 0;
		onHorizontalReject = onReject ?? null;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		guard(e.currentTarget as HTMLElement);
		holdTimer = setTimeout(() => promote(id, orderedIds), HOLD_DELAY);
	}

	function onPointerMove(e: PointerEvent, id: string, orderedIds: string[]) {
		if (pendingId === id) {
			const dx = e.clientX - startX;
			const dy = e.clientY - startY;
			if (Math.hypot(dx, dy) > JITTER_TOLERANCE) {
				// Not a hold — abandon it. Horizontal movement hands off to swipe; vertical
				// is left to native scroll.
				if (holdTimer) clearTimeout(holdTimer);
				holdTimer = null;
				pendingId = null;
				if (Math.abs(dx) > Math.abs(dy)) onHorizontalReject?.(e);
				onHorizontalReject = null;
			}
			return;
		}
		if (draggingId !== id) return;
		dragOffsetY = e.clientY - startY;
		if (!rowSize) return;
		const delta = Math.round(dragOffsetY / rowSize);
		targetIndex = Math.max(0, Math.min(orderedIds.length - 1, startIndex + delta));
	}

	function onPointerUp(id: string, onReorder: (fromIndex: number, toIndex: number) => void) {
		unguard?.();
		if (holdTimer) clearTimeout(holdTimer);
		holdTimer = null;
		onHorizontalReject = null;
		if (pendingId === id) {
			pendingId = null;
			return;
		}
		if (draggingId !== id) return;
		const fromIndex = startIndex;
		const toIndex = targetIndex;
		draggingId = null;
		dragOffsetY = 0;
		rowSize = 0;
		if (toIndex !== fromIndex) onReorder(fromIndex, toIndex);
	}

	function cancel() {
		unguard?.();
		if (holdTimer) clearTimeout(holdTimer);
		holdTimer = null;
		onHorizontalReject = null;
		pendingId = null;
		draggingId = null;
		dragOffsetY = 0;
		rowSize = 0;
	}

	return {
		registerRef,
		isDragging,
		offsetFor,
		onPointerDown,
		onPointerMove,
		onPointerUp,
		cancel
	};
}
