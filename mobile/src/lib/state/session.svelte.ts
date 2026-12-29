import { goto } from '$app/navigation';
import { tokenStore } from './tokenStore';
import type { User } from '#lib/types/user.ts';
import { getCurrentUser } from '#lib/api/auth.ts';
import { setAuthToken, setRefreshToken, NetworkError, waitForOnline } from '#lib/api/client.ts';
import { markAuthReady } from './authReady';
import { activePantry } from './activePantry.svelte';
import { onForceLogout, onTokensRefreshed } from './authEvents';
import { toast } from './toast.svelte';
import { t } from '../i18n/index.svelte';

const TOKEN_KEY = 'stokpot.token';
const REFRESH_TOKEN_KEY = 'stokpot.refreshToken';

class SessionState {
	token = $state<string | null>(null);
	refreshToken = $state<string | null>(null);
	user = $state<User | null>(null);
	ready = $state(false);

	async restore() {
		const [token, refreshToken] = await Promise.all([
			tokenStore.get(TOKEN_KEY),
			tokenStore.get(REFRESH_TOKEN_KEY)
		]);
		if (!token || !refreshToken) {
			this.ready = true;
			markAuthReady();
			return;
		}
		// Attach both tokens and unblock any waiting apiFetch calls before validating them —
		// validation itself goes through apiFetch, which awaits this same readiness signal.
		setAuthToken(token);
		setRefreshToken(refreshToken);
		markAuthReady();
		try {
			// Reads fail fast offline (STO-165), but a cold start keeps the old grace period:
			// a phone still reconnecting shouldn't wipe a good session.
			this.user = await getCurrentUser().catch(async (err) => {
				if (err instanceof NetworkError && (await waitForOnline())) return getCurrentUser();
				throw err;
			});
			this.token = token;
			this.refreshToken = refreshToken;
		} catch {
			setAuthToken(null);
			setRefreshToken(null);
			await Promise.all([tokenStore.remove(TOKEN_KEY), tokenStore.remove(REFRESH_TOKEN_KEY)]);
		}
		this.ready = true;
	}

	async signIn({
		accessToken,
		refreshToken,
		user
	}: {
		accessToken: string;
		refreshToken: string;
		user: User;
	}) {
		this.token = accessToken;
		this.refreshToken = refreshToken;
		this.user = user;
		setAuthToken(accessToken);
		setRefreshToken(refreshToken);
		await Promise.all([
			tokenStore.set(TOKEN_KEY, accessToken),
			tokenStore.set(REFRESH_TOKEN_KEY, refreshToken)
		]);
	}

	// Updates only the reactive user, no token/Preferences writes — for cases like
	// verify-email where the tokens don't change, only the user record does.
	setUser(user: User) {
		this.user = user;
	}

	async signOut() {
		this.token = null;
		this.refreshToken = null;
		this.user = null;
		setAuthToken(null);
		setRefreshToken(null);
		await Promise.all([
			tokenStore.remove(TOKEN_KEY),
			tokenStore.remove(REFRESH_TOKEN_KEY),
			activePantry.clear()
		]);
	}
}

export const session = new SessionState();

// Runs once per app boot, regardless of which route is entered first (including a hard
// reload on a deep route) — every apiFetch call awaits `authReady`, which this resolves.
export const sessionRestored = session.restore();

onForceLogout(() => {
	// Clear local state and always navigate to /welcome — without this, a session dying
	// while the user is already deep in the app (not on the root route) would just leave
	// them stranded on a page whose data requests now silently fail. Fires only when a
	// request that carried a token gets a 401 (expired refresh token, token reuse, or stored
	// tokens rejected during restore()); signed-out requests never trigger it (STO-164).
	session.signOut();
	toast.push(t('session.expired'));
	goto('/welcome');
});

onTokensRefreshed(({ accessToken, refreshToken }) => {
	session.token = accessToken;
	session.refreshToken = refreshToken;
	tokenStore.set(TOKEN_KEY, accessToken);
	tokenStore.set(REFRESH_TOKEN_KEY, refreshToken);
});
