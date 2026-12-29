import { tick } from 'svelte';
import { PASSWORD_PATTERN } from '#lib/passwordPolicy.ts';
import type { TranslationKey } from '#lib/i18n/translations.ts';

// Inline per-field checks for the auth forms (STO-160). Forms use `novalidate`: native
// bubbles show one field at a time, and iOS WKWebView shows none at all.
export type FieldErrors = Record<string, TranslationKey>;

const PASSWORD_RE = new RegExp(`^${PASSWORD_PATTERN}$`);
// Same limits as api/src/schemas/auth.schema.ts; anything past them is a vague 400.
export const USERNAME_MAX = 64;
export const PASSWORD_MAX = 72;
// zod's email regex (registerSchema uses z.email()), so a typo like "a@b..com" is caught here.
const EMAIL_RE = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;

export const isEmail = (v: string) => v.trim().length <= 254 && EMAIL_RE.test(v.trim());
export const isStrongPassword = (v: string) => PASSWORD_RE.test(v);
export const isCode = (v: string) => /^\d{6}$/.test(v.trim());

// After the messages render, move focus to the first invalid field.
export async function focusFirstInvalid(form: HTMLFormElement | undefined) {
	await tick();
	form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}
