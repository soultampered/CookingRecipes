import { authReady } from '#lib/state/authReady.ts';
import { triggerForceLogout, triggerTokensRefreshed } from '#lib/state/authEvents.ts';
import { locale, t } from '#lib/i18n/index.svelte.ts';

export class ApiError extends Error {
	status: number;
	code?: string;
	retryAfterSeconds?: number;

	constructor(status: number, message: string, code?: string, retryAfterSeconds?: number) {
		super(message);
		this.status = status;
		this.code = code;
		this.retryAfterSeconds = retryAfterSeconds;
	}
}

// A dropped/never-established connection (offline, DNS failure, timeout), as opposed to a
// normal HTTP error response. Extends ApiError so the `err instanceof ApiError ? err.message
// : '...'` pattern already used at every call site surfaces this message for free.
export class NetworkError extends ApiError {
	constructor(message = "You're offline. Check your connection and try again.") {
		super(0, message, 'OFFLINE');
	}
}

// Thrown after a 401 has signed the user out. Its message is the session-expired text, so a
// caller's `toast.push(err.message)` repeats that toast instead of a raw "Unauthorized".
export class SessionEndedError extends ApiError {
	constructor() {
		super(401, t('session.expired'), 'SESSION_ENDED');
	}
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';

export function apiBaseUrl(): string {
	return BASE_URL;
}

// Photos are public by token, served from the API origin.
export function photoUrl(id: string): string {
	return `${BASE_URL}/photos/${id}`;
}

let authToken: string | null = null;
let refreshTokenValue: string | null = null;

export function setAuthToken(token: string | null) {
	authToken = token;
}

export function setRefreshToken(token: string | null) {
	refreshTokenValue = token;
}

// Bare fetch, not routed through apiFetch — apiFetch's own 401 handling below calls this,
// so going through apiFetch here would recurse into that same handling.
async function tryRefresh(): Promise<{ accessToken: string; refreshToken: string } | null> {
	if (!refreshTokenValue) return null;
	try {
		const res = await fetch(`${BASE_URL}/auth/refresh`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ refreshToken: refreshTokenValue })
		});
		if (!res.ok) return null;
		return (await res.json()) as { accessToken: string; refreshToken: string };
	} catch {
		return null;
	}
}

function isOffline() {
	return typeof navigator !== 'undefined' && navigator.onLine === false;
}

// Bounded wait for the browser to report connectivity restored, so a request retries once
// automatically instead of just failing — but never hangs indefinitely if the device stays
// offline.
export function waitForOnline(timeoutMs = 10_000): Promise<boolean> {
	if (!isOffline()) return Promise.resolve(true);
	if (typeof window === 'undefined') return Promise.resolve(false);
	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			window.removeEventListener('online', onOnline);
			resolve(false);
		}, timeoutMs);
		function onOnline() {
			clearTimeout(timer);
			window.removeEventListener('online', onOnline);
			resolve(true);
		}
		window.addEventListener('online', onOnline);
	});
}

async function rawFetch(path: string, init: RequestInit): Promise<Response> {
	if (isOffline()) throw new NetworkError();
	try {
		return await fetch(`${BASE_URL}${path}`, init);
	} catch {
		throw new NetworkError();
	}
}

export async function apiFetch<T>(
	path: string,
	options: RequestInit = {},
	_isAuthRetry = false,
	_isNetworkRetry = false
): Promise<T> {
	await authReady;
	// Only a request that carried a session can end one (STO-164).
	const sentToken = !!authToken;

	// options first, so its headers merge instead of replacing Authorization.
	const init: RequestInit = {
		...options,
		headers: {
			'Content-Type': 'application/json',
			// STO-172: emails follow the app language.
			'Accept-Language': locale.current,
			...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
			...options.headers
		}
	};

	// Already offline: reads fail now so the offline state shows at once (STO-165);
	// writes still get the short wait-and-retry.
	const isRead = !options.method || options.method.toUpperCase() === 'GET';

	let res: Response;
	try {
		res = await rawFetch(path, init);
	} catch (err) {
		if (err instanceof NetworkError && !_isNetworkRetry && !(isRead && isOffline()) && (await waitForOnline())) {
			return apiFetch<T>(path, options, _isAuthRetry, true);
		}
		throw err;
	}

	if (res.status === 401 && sentToken) {
		if (!_isAuthRetry) {
			const body = await res
				.clone()
				.json()
				.catch(() => null);
			if (body?.code === 'TOKEN_EXPIRED') {
				const refreshed = await tryRefresh();
				if (refreshed) {
					setAuthToken(refreshed.accessToken);
					setRefreshToken(refreshed.refreshToken);
					triggerTokensRefreshed(refreshed);
					return apiFetch<T>(path, options, true, _isNetworkRetry);
				}
			}
		}
		triggerForceLogout();
		throw new SessionEndedError();
	}

	if (!res.ok) {
		let message = `Request failed (${res.status})`;
		let code: string | undefined;
		let retryAfterSeconds: number | undefined;
		try {
			const body = await res.json();
			if (body?.error) message = body.error;
			if (typeof body?.code === 'string') code = body.code;
			if (typeof body?.retryAfterSeconds === 'number') retryAfterSeconds = body.retryAfterSeconds;
		} catch {
			// response had no JSON body; fall back to the generic message
		}
		throw new ApiError(res.status, message, code, retryAfterSeconds);
	}

	if (res.status === 204) return undefined as T;
	return res.json() as Promise<T>;
}
