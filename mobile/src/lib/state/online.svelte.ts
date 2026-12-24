// Live navigator.onLine (STO-165). Capacitor WebViews fire online/offline too.
class OnlineState {
	current = $state(typeof navigator === 'undefined' ? true : navigator.onLine);

	constructor() {
		if (typeof window === 'undefined') return;
		window.addEventListener('online', () => (this.current = true));
		window.addEventListener('offline', () => (this.current = false));
	}
}

export const online = new OnlineState();
