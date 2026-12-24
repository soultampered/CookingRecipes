<script lang="ts">
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { requestPasswordReset, resetPassword } from '$lib/api/auth';
	import { toast } from '$lib/state/toast.svelte';
	import { ApiError } from '$lib/api/client';
	import { t } from '$lib/i18n/index.svelte';
	import LanguageSwitch from '$lib/components/LanguageSwitch.svelte';
	import { errorText } from '$lib/i18n/apiError';
	import { isStrongPassword, isCode, focusFirstInvalid, PASSWORD_MAX, type FieldErrors } from '$lib/utils/authValidation';

	let required = $derived(page.url.searchParams.get('required') === '1');

	let stage = $state<'request' | 'reset'>('request');

	let identifier = $state('');
	let requesting = $state(false);

	let code = $state('');
	let newPassword = $state('');
	let resetting = $state(false);
	let requestErrors = $state<FieldErrors>({});
	let resetErrors = $state<FieldErrors>({});
	let requestForm = $state<HTMLFormElement>();
	let resetForm = $state<HTMLFormElement>();

	// Server: codes die after 5 wrong tries; a new code can't be sent within 60s of the last.
	const MAX_TRIES = 5;
	const RESEND_COOLDOWN_SECONDS = 60;
	let failedTries = $state(0);
	let sentTo = '';
	let resending = $state(false);
	let cooldownRemaining = $state(0);
	let cooldownInterval: ReturnType<typeof setInterval> | undefined;

	function startCooldown(seconds: number) {
		cooldownRemaining = seconds;
		clearInterval(cooldownInterval);
		cooldownInterval = setInterval(() => {
			cooldownRemaining -= 1;
			if (cooldownRemaining <= 0) clearInterval(cooldownInterval);
		}, 1000);
	}

	onDestroy(() => clearInterval(cooldownInterval));

	function codeSent() {
		toast.push(t('forgotPassword.codeSent'), 'info');
		sentTo = identifier.trim().toLowerCase();
		failedTries = 0;
		code = '';
		startCooldown(RESEND_COOLDOWN_SECONDS);
	}

	async function handleRequest(event: SubmitEvent) {
		event.preventDefault();
		requestErrors = identifier.trim() ? {} : { identifier: 'authForm.identifierRequired' };
		if (requestErrors.identifier) return focusFirstInvalid(requestForm);
		// The server silently drops a resend inside the cooldown, so go back to the code step instead.
		if (cooldownRemaining > 0 && identifier.trim().toLowerCase() === sentTo) {
			stage = 'reset';
			return;
		}
		requesting = true;
		try {
			await requestPasswordReset(identifier);
			codeSent();
			stage = 'reset';
		} catch (err) {
			toast.push(errorText(err, 'forgotPassword.errorRequest'));
		} finally {
			requesting = false;
		}
	}

	async function handleReset(event: SubmitEvent) {
		event.preventDefault();
		const next: FieldErrors = {};
		if (!isCode(code)) next.code = 'authForm.codeInvalid';
		if (!newPassword) next.password = 'authForm.passwordRequired';
		else if (newPassword.length > PASSWORD_MAX) next.password = 'authForm.passwordTooLong';
		else if (!isStrongPassword(newPassword)) next.password = 'errors.WEAK_PASSWORD';
		resetErrors = next;
		if (Object.keys(next).length) return focusFirstInvalid(resetForm);
		resetting = true;
		try {
			await resetPassword({ identifier, code, newPassword });
			toast.push(t('forgotPassword.resetDone'), 'info');
			await goto('/welcome');
		} catch (err) {
			if (err instanceof ApiError && err.code === 'INVALID_RESET') {
				failedTries += 1;
				toast.push(t(failedTries >= MAX_TRIES ? 'forgotPassword.tooManyTries' : 'forgotPassword.invalidCode'));
			} else if (err instanceof ApiError && err.code === 'WEAK_PASSWORD') {
				resetErrors = { password: 'errors.WEAK_PASSWORD' };
				focusFirstInvalid(resetForm);
			} else {
				toast.push(errorText(err, 'forgotPassword.errorReset'));
			}
		} finally {
			resetting = false;
		}
	}

	async function handleResend() {
		if (cooldownRemaining > 0) return;
		resending = true;
		try {
			await requestPasswordReset(identifier);
			codeSent();
		} catch (err) {
			if (err instanceof ApiError && err.status === 429) startCooldown(RESEND_COOLDOWN_SECONDS);
			toast.push(errorText(err, 'forgotPassword.errorRequest'));
		} finally {
			resending = false;
		}
	}
</script>

<div class="forgot">
	<LanguageSwitch />
	<h1>{t('forgotPassword.title')}</h1>

	{#if required}
		<div class="banner">
			{t('forgotPassword.forcedBanner')}
		</div>
	{/if}

	{#if stage === 'request'}
		<p class="hint">{t('forgotPassword.requestHint')}</p>
		<form onsubmit={handleRequest} novalidate bind:this={requestForm}>
			<label>
				{t('forgotPassword.identifier')}
				<input
					type="text"
					autocapitalize="none"
					autocorrect="off"
					spellcheck="false"
					autocomplete="username"
					bind:value={identifier}
					maxlength="254"
					oninput={() => (requestErrors = {})}
					required
					aria-invalid={!!requestErrors.identifier}
					aria-describedby={requestErrors.identifier ? 'identifier-error' : undefined}
				/>
				{#if requestErrors.identifier}<span class="field-error" id="identifier-error">{t(requestErrors.identifier)}</span>{/if}
			</label>
			<button type="submit" disabled={requesting}>
				{requesting ? t('forgotPassword.sending') : t('forgotPassword.sendCode')}
			</button>
		</form>
		<a class="link" href="/welcome">{t('forgotPassword.backToLogin')}</a>
	{:else}
		<p class="hint">{t('forgotPassword.resetHint')}</p>
		<form onsubmit={handleReset} novalidate bind:this={resetForm}>
			<label>
				{t('forgotPassword.resetCode')}
				<input
					type="text"
					inputmode="numeric"
					maxlength="6"
					bind:value={code}
					oninput={() => {
						const { code: _, ...rest } = resetErrors;
						resetErrors = rest;
					}}
					autocomplete="one-time-code"
					required
					aria-invalid={!!resetErrors.code}
					aria-describedby={resetErrors.code ? 'code-error' : undefined}
				/>
				{#if resetErrors.code}<span class="field-error" id="code-error">{t(resetErrors.code)}</span>{/if}
			</label>
			<label>
				{t('forgotPassword.newPassword')}
				<input
					type="password"
					bind:value={newPassword}
					oninput={() => {
						const { password: _, ...rest } = resetErrors;
						resetErrors = rest;
					}}
					required
					aria-invalid={!!resetErrors.password}
					aria-describedby={resetErrors.password ? 'password-error' : 'password-hint'}
				/>
				{#if resetErrors.password}
					<span class="field-error" id="password-error">{t(resetErrors.password)}</span>
				{:else}
					<small id="password-hint">{t('welcome.passwordHint')}</small>
				{/if}
			</label>
			<button type="submit" disabled={resetting}>
				{resetting ? t('forgotPassword.resetting') : t('forgotPassword.resetPassword')}
			</button>
		</form>
		<button type="button" class="link" onclick={handleResend} disabled={resending || cooldownRemaining > 0}>
			{resending
				? t('forgotPassword.sending')
				: cooldownRemaining > 0
					? t('forgotPassword.resendCooldown', { seconds: cooldownRemaining })
					: t('forgotPassword.resend')}
		</button>
		<button type="button" class="link" onclick={() => (stage = 'request')}>
			{t('forgotPassword.changeIdentifier')}
		</button>
		<a class="link" href="/welcome">{t('forgotPassword.backToLogin')}</a>
	{/if}
</div>

<style>
	.forgot {
		max-width: 360px;
		margin: 0 auto;
		padding: 2rem 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.hint {
		color: var(--ink-soft);
		font-size: 0.9rem;
		line-height: 1.5;
	}
	.banner {
		background: var(--warn-soft);
		color: var(--warn);
		border-radius: 8px;
		padding: 0.7rem 0.8rem;
		font-size: 0.85rem;
		line-height: 1.5;
	}
	form {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.85rem;
	}
	input {
		padding: 0.6rem 0.7rem;
		border: 1px solid var(--line);
		border-radius: 8px;
		font-size: 1rem;
		background: var(--paper-raised);
		color: var(--ink);
	}
	input[aria-invalid='true'] {
		border-color: var(--bad);
	}
	.field-error {
		color: var(--bad);
		font-size: 0.78rem;
	}
	button[type='submit'] {
		padding: 0.7rem;
		border-radius: 8px;
		border: none;
		background: var(--accent);
		color: var(--paper-raised);
		font-weight: 600;
		cursor: pointer;
	}
	.link {
		background: none;
		border: none;
		color: var(--accent);
		font-size: 0.85rem;
		text-decoration: underline;
		cursor: pointer;
		padding: 0;
		align-self: center;
	}
</style>
