<script lang="ts">
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { requestPasswordReset, resetPassword } from '$lib/api/auth';
	import { toast } from '$lib/state/toast.svelte';
	import { ApiError } from '$lib/api/client';
	import { t } from '$lib/i18n/index.svelte';
	import { PASSWORD_PATTERN } from '$lib/passwordPolicy';

	let required = $derived(page.url.searchParams.get('required') === '1');

	let stage = $state<'request' | 'reset'>('request');

	let identifier = $state('');
	let requesting = $state(false);

	let code = $state('');
	let newPassword = $state('');
	let resetting = $state(false);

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
			toast.push(err instanceof ApiError ? err.message : t('forgotPassword.errorRequest'));
		} finally {
			requesting = false;
		}
	}

	async function handleReset(event: SubmitEvent) {
		event.preventDefault();
		resetting = true;
		try {
			await resetPassword({ identifier, code, newPassword });
			toast.push(t('forgotPassword.resetDone'), 'info');
			await goto('/welcome');
		} catch (err) {
			if (err instanceof ApiError && err.code === 'INVALID_RESET') {
				failedTries += 1;
				toast.push(t(failedTries >= MAX_TRIES ? 'forgotPassword.tooManyTries' : 'forgotPassword.invalidCode'));
			} else {
				toast.push(err instanceof ApiError ? err.message : t('forgotPassword.errorReset'));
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
			toast.push(err instanceof ApiError ? err.message : t('forgotPassword.errorRequest'));
		} finally {
			resending = false;
		}
	}
</script>

<div class="forgot">
	<h1>{t('forgotPassword.title')}</h1>

	{#if required}
		<div class="banner">
			{t('forgotPassword.forcedBanner')}
		</div>
	{/if}

	{#if stage === 'request'}
		<p class="hint">{t('forgotPassword.requestHint')}</p>
		<form onsubmit={handleRequest}>
			<label>
				{t('forgotPassword.identifier')}
				<input type="text" bind:value={identifier} required />
			</label>
			<button type="submit" disabled={requesting}>
				{requesting ? t('forgotPassword.sending') : t('forgotPassword.sendCode')}
			</button>
		</form>
		<a class="link" href="/welcome">{t('forgotPassword.backToLogin')}</a>
	{:else}
		<p class="hint">{t('forgotPassword.resetHint')}</p>
		<form onsubmit={handleReset}>
			<label>
				{t('forgotPassword.resetCode')}
				<input
					type="text"
					inputmode="numeric"
					maxlength="6"
					bind:value={code}
					autocomplete="one-time-code"
					required
				/>
			</label>
			<label>
				{t('forgotPassword.newPassword')}
				<input
					type="password"
					bind:value={newPassword}
					required
					minlength="8"
					pattern={PASSWORD_PATTERN}
					title={t('welcome.passwordHint')}
				/>
				<small>{t('welcome.passwordHint')}</small>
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
