import type { HandleClientError } from '@sveltejs/kit';
import { NetworkError } from '$lib/api/client';
import { t } from '$lib/i18n/index.svelte';

// Without this SvelteKit masks every unexpected load error as "Internal Error" (STO-165).
export const handleError: HandleClientError = ({ error }) => {
	if (error instanceof NetworkError) return { message: t('error.offline'), code: 'OFFLINE' };
};
