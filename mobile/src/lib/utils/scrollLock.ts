// Stops `main` scrolling behind an open sheet; counted so nested sheets unlock once.
let locks = 0;

export function lockMainScroll(_node: HTMLElement) {
	const main = document.querySelector('main');
	if (main && locks++ === 0) main.style.overflow = 'hidden';
	return {
		destroy() {
			if (main && --locks === 0) main.style.overflow = '';
		}
	};
}
