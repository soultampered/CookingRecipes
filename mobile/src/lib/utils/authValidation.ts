import { tick } from 'svelte';
import { PASSWORD_PATTERN } from '$lib/passwordPolicy';
import type { TranslationKey } from '$lib/i18n/translations';

// Inline per-field checks for the auth forms (STO-160). Forms use `novalidate`: native
// bubbles show one field at a time, and iOS WKWebView shows none at all.
export type FieldErrors = Record<string, TranslationKey>;

const PASSWORD_RE = new RegExp(`^${PASSWORD_PATTERN}$`);
// Loose on purpose: catches typos like a missing @; the server has the final say.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isEmail = (v: string) => EMAIL_RE.test(v.trim());
export const isStrongPassword = (v: string) => PASSWORD_RE.test(v);
export const isCode = (v: string) => /^\d{6}$/.test(v.trim());

// After the messages render, move focus to the first invalid field.
export async function focusFirstInvalid(form: HTMLFormElement | undefined) {
	await tick();
	form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}
