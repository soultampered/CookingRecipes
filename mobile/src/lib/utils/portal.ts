// Moves a node to <body>, out of `main` (the app's scroller), so fixed overlays aren't
// clipped by it or scrolled with it (STO-147). Svelte can't find a moved node when it
// tears the block down, so it's removed here (after any outro).
export function portal(node: HTMLElement) {
	document.body.appendChild(node);
	return {
		destroy() {
			node.remove();
		}
	};
}
