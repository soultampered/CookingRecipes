<script lang="ts">
	import { goto } from '$app/navigation';
	import { login, register, verifyLoginCode } from '$lib/api/auth';
	import { session } from '$lib/state/session.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import { ApiError } from '$lib/api/client';
	import { t } from '$lib/i18n/index.svelte';
	import type { TranslationKey } from '$lib/i18n/translations';
	import type { User } from '$lib/types/user';
	import { PASSWORD_PATTERN } from '$lib/passwordPolicy';

	function postAuthRedirect(user: User) {
		if (user.mustResetPassword) return goto('/forgot-password?required=1');
		if (!user.emailVerified) return goto('/verify-email');
		return goto('/dashboard');
	}

	let mode = $state<'login' | 'register'>('login');

	let identifier = $state('');
	let loginPassword = $state('');
	let loggingIn = $state(false);
	// Set with 2FA: shows the code step.
	let challengeId = $state<string | null>(null);
	let loginCode = $state('');

	// The server has cancelled the challenge: only a fresh password step can get a new code.
	const DEAD_CHALLENGE = new Map<string, TranslationKey>([
		['CODE_EXPIRED', 'welcome.codeExpired'],
		['TOO_MANY_ATTEMPTS', 'welcome.tooManyCodeTries'],
		['CHALLENGE_GONE', 'welcome.challengeGone']
	]);

	let username = $state('');
	let email = $state('');
	let registerPassword = $state('');
	let registering = $state(false);

	async function handleLogin(event: SubmitEvent) {
		event.preventDefault();
		loggingIn = true;
		try {
			const result = await login({ identifier, password: loginPassword });
			if ('twoFactorRequired' in result) {
				challengeId = result.challengeId;
				loginCode = '';
				return;
			}
			await session.signIn(result);
			await postAuthRedirect(result.user);
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('welcome.errorLogin'));
		} finally {
			loggingIn = false;
		}
	}

	async function handleVerifyCode(event: SubmitEvent) {
		event.preventDefault();
		if (!challengeId) return;
		loggingIn = true;
		try {
			const result = await verifyLoginCode(challengeId, loginCode.trim());
			await session.signIn(result);
			await postAuthRedirect(result.user);
		} catch (err) {
			const dead = err instanceof ApiError && err.code ? DEAD_CHALLENGE.get(err.code) : undefined;
			if (dead) {
				// Back to the password step; identifier and password stay filled in.
				challengeId = null;
				loginCode = '';
				toast.push(t(dead));
			} else if (err instanceof ApiError && err.code === 'INVALID_CODE') {
				toast.push(t('welcome.incorrectCode'));
			} else {
				toast.push(err instanceof ApiError ? err.message : t('welcome.errorLogin'));
			}
		} finally {
			loggingIn = false;
		}
	}

	async function handleRegister(event: SubmitEvent) {
		event.preventDefault();
		registering = true;
		try {
			const result = await register({ username, email, password: registerPassword });
			await session.signIn(result);
			await postAuthRedirect(result.user);
		} catch (err) {
			toast.push(err instanceof ApiError ? err.message : t('welcome.errorRegister'));
		} finally {
			registering = false;
		}
	}
</script>

<div class="welcome">
	<h1>{t('welcome.brand')}</h1>

	<div class="tabs">
		<button type="button" class:active={mode === 'login'} onclick={() => (mode = 'login')}>
			{t('welcome.login')}
		</button>
		<button type="button" class:active={mode === 'register'} onclick={() => (mode = 'register')}>
			{t('welcome.createAccount')}
		</button>
	</div>

	{#if mode === 'login' && challengeId}
		<form onsubmit={handleVerifyCode}>
			<p class="code-title">{t('welcome.codeTitle')}</p>
			<small>{t('welcome.codeHint')}</small>
			<label>
				{t('welcome.code')}
				<input
					type="text"
					inputmode="numeric"
					autocomplete="one-time-code"
					pattern={'[0-9]{6}'}
					maxlength="6"
					bind:value={loginCode}
					required
				/>
			</label>
			<button type="submit" disabled={loggingIn}>
				{loggingIn ? t('welcome.verifying') : t('welcome.verify')}
			</button>
		</form>
		<button type="button" class="link link-btn" onclick={() => (challengeId = null)}>
			{t('welcome.backToLogin')}
		</button>
	{:else if mode === 'login'}
		<form onsubmit={handleLogin}>
			<label>
				{t('welcome.identifier')}
				<input type="text" bind:value={identifier} required />
			</label>
			<label>
				{t('welcome.password')}
				<input type="password" bind:value={loginPassword} required />
			</label>
			<button type="submit" disabled={loggingIn}>
				{loggingIn ? t('welcome.loggingIn') : t('welcome.login')}
			</button>
		</form>
		<a class="link" href="/forgot-password">{t('welcome.forgotPassword')}</a>
	{:else}
		<form onsubmit={handleRegister}>
			<label>
				{t('welcome.username')}
				<input type="text" bind:value={username} required />
			</label>
			<label>
				{t('welcome.email')}
				<input type="email" bind:value={email} required />
			</label>
			<label>
				{t('welcome.password')}
				<input
					type="password"
					bind:value={registerPassword}
					required
					minlength="8"
					pattern={PASSWORD_PATTERN}
					title={t('welcome.passwordHint')}
				/>
				<small>{t('welcome.passwordHint')}</small>
			</label>
			<button type="submit" disabled={registering}>
				{registering ? t('welcome.creating') : t('welcome.createAccount')}
			</button>
		</form>
		<p class="legal">
			{t('welcome.legalPrefix')}
			<a href="https://stokpot.ca/terms" target="_blank">{t('welcome.legalTerms')}</a>
			{t('welcome.legalAnd')}
			<a href="https://stokpot.ca/privacy" target="_blank">{t('welcome.legalPrivacy')}</a>
		</p>
	{/if}
</div>

<style>
	.welcome {
		max-width: 360px;
		min-height: 100%;
		margin: 0 auto;
		padding: 12vh 1.25rem 2rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.tabs {
		display: flex;
		border: 1px solid var(--line);
		border-radius: 8px;
		overflow: hidden;
	}
	.tabs button {
		flex: 1;
		padding: 0.6rem;
		background: var(--paper-raised);
		border: none;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--ink-soft);
		cursor: pointer;
	}
	.tabs button.active {
		background: var(--accent);
		color: var(--paper-raised);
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
		align-self: center;
		color: var(--accent);
		font-size: 0.85rem;
		text-decoration: underline;
	}
	.link-btn {
		border: none;
		background: none;
		font-family: inherit;
		cursor: pointer;
	}
	.code-title {
		margin: 0;
		font-weight: 600;
	}
	.legal {
		text-align: center;
		font-size: 0.78rem;
		color: var(--ink-soft);
		line-height: 1.5;
	}
	.legal a {
		color: var(--accent);
	}
</style>
