<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { login, register, verifyLoginCode } from '#lib/api/auth.ts';
	import { session } from '#lib/state/session.svelte.ts';
	import { toast } from '#lib/state/toast.svelte.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import type { TranslationKey } from '#lib/i18n/translations.ts';
	import LanguageSwitch from '#lib/components/LanguageSwitch.svelte';
	import { errorText } from '#lib/i18n/apiError.ts';
	import type { User } from '#lib/types/user.ts';
	import { ApiError } from '#lib/api/client.ts';
	import {
		isEmail,
		isStrongPassword,
		isCode,
		focusFirstInvalid,
		USERNAME_MAX,
		PASSWORD_MAX,
		type FieldErrors
	} from '#lib/utils/authValidation.ts';

	// Back to the page that sent us here (STO-164). Same-origin paths only, so "//host" or
	// "/\host" can't bounce the user off-site.
	function nextPath(): string {
		const next = page.url.searchParams.get('next');
		if (!next?.startsWith('/')) return '/dashboard';
		const url = new URL(next, page.url.origin);
		// Auth screens aren't destinations; postAuthRedirect already routes unverified users.
		if (url.origin !== page.url.origin || ['/welcome', '/verify-email'].includes(url.pathname)) return '/dashboard';
		return url.pathname + url.search;
	}

	function postAuthRedirect(user: User) {
		if (user.mustResetPassword) return goto('/forgot-password?required=1');
		if (!user.emailVerified) return goto('/verify-email');
		// Kit 3's goto rejects a ?next= that isn't a route; land on the dashboard instead.
		return goto(nextPath()).catch(() => goto('/dashboard'));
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

	let loginErrors = $state<FieldErrors>({});
	let codeErrors = $state<FieldErrors>({});
	let registerErrors = $state<FieldErrors>({});
	let loginForm = $state<HTMLFormElement>();
	let codeForm = $state<HTMLFormElement>();
	let registerForm = $state<HTMLFormElement>();

	// Clears a field's message as soon as it's edited. "Username or email taken" is one
	// error shown on both fields, so editing either clears both.
	function clearError(errors: FieldErrors, field: string): FieldErrors {
		if (!(field in errors)) return errors;
		const dup = errors[field] === 'errors.DUPLICATE_NAME';
		return Object.fromEntries(
			Object.entries(errors).filter(([k, v]) => k !== field && !(dup && v === 'errors.DUPLICATE_NAME'))
		) as FieldErrors;
	}

	async function handleLogin(event: SubmitEvent) {
		event.preventDefault();
		const next: FieldErrors = {};
		if (!identifier.trim()) next.identifier = 'authForm.identifierRequired';
		if (!loginPassword) next.password = 'authForm.passwordRequired';
		loginErrors = next;
		if (Object.keys(next).length) return focusFirstInvalid(loginForm);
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
			toast.push(errorText(err, 'welcome.errorLogin'));
		} finally {
			loggingIn = false;
		}
	}

	async function handleVerifyCode(event: SubmitEvent) {
		event.preventDefault();
		if (!challengeId) return;
		codeErrors = isCode(loginCode) ? {} : { code: 'authForm.codeInvalid' };
		if (codeErrors.code) return focusFirstInvalid(codeForm);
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
			} else {
				toast.push(errorText(err, 'welcome.errorLogin'));
			}
		} finally {
			loggingIn = false;
		}
	}

	async function handleRegister(event: SubmitEvent) {
		event.preventDefault();
		const next: FieldErrors = {};
		if (!username.trim()) next.username = 'authForm.usernameRequired';
		else if (username.trim().length > USERNAME_MAX) next.username = 'authForm.usernameTooLong';
		if (!email.trim()) next.email = 'authForm.emailRequired';
		else if (!isEmail(email)) next.email = 'authForm.emailInvalid';
		if (!registerPassword) next.password = 'authForm.passwordRequired';
		else if (registerPassword.length > PASSWORD_MAX) next.password = 'authForm.passwordTooLong';
		else if (!isStrongPassword(registerPassword)) next.password = 'errors.WEAK_PASSWORD';
		registerErrors = next;
		if (Object.keys(next).length) return focusFirstInvalid(registerForm);
		registering = true;
		try {
			const result = await register({ username, email, password: registerPassword });
			await session.signIn(result);
			await postAuthRedirect(result.user);
		} catch (err) {
			// The server can't say which of the two is taken, so both fields get the message.
			if (err instanceof ApiError && err.code === 'DUPLICATE_NAME') {
				registerErrors = { username: 'errors.DUPLICATE_NAME', email: 'errors.DUPLICATE_NAME' };
				focusFirstInvalid(registerForm);
			} else if (err instanceof ApiError && err.code === 'WEAK_PASSWORD') {
				registerErrors = { password: 'errors.WEAK_PASSWORD' };
				focusFirstInvalid(registerForm);
			} else {
				toast.push(errorText(err, 'welcome.errorRegister'));
			}
		} finally {
			registering = false;
		}
	}
</script>

<div class="welcome">
	<LanguageSwitch />
	<h1>{t('welcome.brand')}</h1>

	<div class="tabs">
		<button type="button" class={{ active: mode === 'login' }} onclick={() => (mode = 'login')}>
			{t('welcome.login')}
		</button>
		<button type="button" class={{ active: mode === 'register' }} onclick={() => (mode = 'register')}>
			{t('welcome.createAccount')}
		</button>
	</div>

	{#if mode === 'login' && challengeId}
		<form onsubmit={handleVerifyCode} novalidate bind:this={codeForm}>
			<p class="code-title">{t('welcome.codeTitle')}</p>
			<small>{t('welcome.codeHint')}</small>
			<label>
				{t('welcome.code')}
				<input
					type="text"
					inputmode="numeric"
					autocomplete="one-time-code"
					maxlength="6"
					bind:value={loginCode}
					oninput={() => (codeErrors = clearError(codeErrors, 'code'))}
					required
					aria-invalid={!!codeErrors.code}
					aria-describedby={codeErrors.code ? 'code-error' : undefined}
				/>
				{#if codeErrors.code}<span class="field-error" id="code-error">{t(codeErrors.code)}</span>{/if}
			</label>
			<button type="submit" disabled={loggingIn}>
				{loggingIn ? t('welcome.verifying') : t('welcome.verify')}
			</button>
		</form>
		<button type="button" class="link link-btn" onclick={() => (challengeId = null)}>
			{t('welcome.backToLogin')}
		</button>
	{:else if mode === 'login'}
		<form onsubmit={handleLogin} novalidate bind:this={loginForm}>
			<label>
				{t('welcome.identifier')}
				<input
					type="text"
					autocapitalize="none"
					autocorrect="off"
					spellcheck="false"
					autocomplete="username"
					bind:value={identifier}
					maxlength="254"
					oninput={() => (loginErrors = clearError(loginErrors, 'identifier'))}
					required
					aria-invalid={!!loginErrors.identifier}
					aria-describedby={loginErrors.identifier ? 'identifier-error' : undefined}
				/>
				{#if loginErrors.identifier}<span class="field-error" id="identifier-error">{t(loginErrors.identifier)}</span>{/if}
			</label>
			<label>
				{t('welcome.password')}
				<input
					type="password"
					bind:value={loginPassword}
					maxlength={PASSWORD_MAX}
					oninput={() => (loginErrors = clearError(loginErrors, 'password'))}
					required
					aria-invalid={!!loginErrors.password}
					aria-describedby={loginErrors.password ? 'login-password-error' : undefined}
				/>
				{#if loginErrors.password}<span class="field-error" id="login-password-error">{t(loginErrors.password)}</span>{/if}
			</label>
			<button type="submit" disabled={loggingIn}>
				{loggingIn ? t('welcome.loggingIn') : t('welcome.login')}
			</button>
		</form>
		<a class="link" href="/forgot-password">{t('welcome.forgotPassword')}</a>
	{:else}
		<form onsubmit={handleRegister} novalidate bind:this={registerForm}>
			<label>
				{t('welcome.username')}
				<input
					type="text"
					autocapitalize="none"
					bind:value={username}
					oninput={() => (registerErrors = clearError(registerErrors, 'username'))}
					required
					aria-invalid={!!registerErrors.username}
					aria-describedby={registerErrors.username ? 'username-error' : undefined}
				/>
				{#if registerErrors.username}<span class="field-error" id="username-error">{t(registerErrors.username)}</span>{/if}
			</label>
			<label>
				{t('welcome.email')}
				<input
					type="email"
					autocapitalize="none"
					autocomplete="email"
					bind:value={email}
					oninput={() => (registerErrors = clearError(registerErrors, 'email'))}
					required
					aria-invalid={!!registerErrors.email}
					aria-describedby={registerErrors.email ? 'email-error' : undefined}
				/>
				{#if registerErrors.email}<span class="field-error" id="email-error">{t(registerErrors.email)}</span>{/if}
			</label>
			<label>
				{t('welcome.password')}
				<input
					type="password"
					bind:value={registerPassword}
					oninput={() => (registerErrors = clearError(registerErrors, 'password'))}
					required
					aria-invalid={!!registerErrors.password}
					aria-describedby={registerErrors.password ? 'register-password-error' : 'password-hint'}
				/>
				{#if registerErrors.password}
					<span class="field-error" id="register-password-error">{t(registerErrors.password)}</span>
				{:else}
					<small id="password-hint">{t('welcome.passwordHint')}</small>
				{/if}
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
