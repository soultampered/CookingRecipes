// STO-151: Keyboard.resize is 'none' and iOS auto-scroll is off (nav-bar drift fix), so
// nothing native scrolls a focused field above the keyboard. `main` is the only scroller.
const FIELD = 'input, textarea, select, [contenteditable]';
// Gap between the field and the keyboard.
const GAP_PX = 16;
// main's padding-bottom transition (+layout.svelte) must finish before there's room to scroll.
const SETTLE_MS = 260;

// Fixed UI (docked add bar, sheets) places itself; scrolling main can't move it.
function scrollsWithMain(el: HTMLElement, main: HTMLElement): boolean {
	for (let n: HTMLElement | null = el; n && n !== main; n = n.parentElement) {
		if (getComputedStyle(n).position === 'fixed') return false;
	}
	return true;
}

export function revealFocused(main: HTMLElement, keyboardHeight: () => number) {
	let timer: ReturnType<typeof setTimeout> | undefined;

	function reveal(el: Element | null = document.activeElement) {
		if (!(el instanceof HTMLElement) || !el.matches(FIELD) || !main.contains(el) || !scrollsWithMain(el, main)) return;
		const visibleBottom = Math.min(main.getBoundingClientRect().bottom, window.innerHeight - keyboardHeight());
		const overflow = el.getBoundingClientRect().bottom + GAP_PX - visibleBottom;
		if (overflow > 0) main.scrollBy({ top: overflow, behavior: 'smooth' });
	}

	function revealSoon(el: Element | null = document.activeElement) {
		clearTimeout(timer);
		timer = setTimeout(() => reveal(el), SETTLE_MS);
	}

	const onFocusIn = (e: FocusEvent) => revealSoon(e.target as Element);
	// A growing textarea keeps its caret line in view.
	const onInput = (e: Event) => {
		if (e.target instanceof HTMLTextAreaElement) reveal(e.target);
	};
	main.addEventListener('focusin', onFocusIn);
	main.addEventListener('input', onInput);

	return {
		revealSoon,
		destroy() {
			clearTimeout(timer);
			main.removeEventListener('focusin', onFocusIn);
			main.removeEventListener('input', onInput);
		}
	};
}
