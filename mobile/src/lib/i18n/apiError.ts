import { ApiError } from '#lib/api/client.ts';
import { translations, type TranslationKey } from './translations';
import { t } from './index.svelte';

// API errors carry a stable `code`; show `errors.<code>` in the app's language (STO-156).
// Unknown code: the server's message. No code (500s, bad body) or not an ApiError: `fallback`.
export function errorText(err: unknown, fallback: TranslationKey): string {
	if (!(err instanceof ApiError)) return t(fallback);
	if (!err.code) return t(fallback);
	const key = `errors.${err.code}`;
	return key in translations.en ? t(key as TranslationKey) : err.message;
}
