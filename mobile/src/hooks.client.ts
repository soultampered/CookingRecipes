import type { HandleClientError } from '@sveltejs/kit/hooks';
import { NetworkError } from '#lib/api/client.ts';
import { t } from '#lib/i18n/index.svelte.ts';

// Without this SvelteKit masks every unexpected load error as "Internal Error" (STO-165).
export const handleError: HandleClientError = ({ error }) => {
	if (error instanceof NetworkError) return { message: t('error.offline'), code: 'OFFLINE' };
};
