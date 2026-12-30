import { redirect } from '@sveltejs/kit';
import { session, sessionRestored } from '#lib/state/session.svelte.ts';

export const ssr = false;
export const prerender = false;

// Reachable without a session. '/' redirects by itself.
const PUBLIC_ROUTES = new Set(['/', '/welcome', '/forgot-password']);

export const load = async ({ url }) => {
	await sessionRestored;
	// STO-164: signed out on a protected route (web reload, deep link after sign-out): go to
	// sign-in before the page mounts and fires requests, and come back after.
	if (!session.user && !PUBLIC_ROUTES.has(url.pathname)) {
		throw redirect(302, `/welcome?next=${encodeURIComponent(url.pathname + url.search)}`);
	}
};
