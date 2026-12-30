<script lang="ts">
	import { locale, t } from '#lib/i18n/index.svelte.ts';
	import type { Locale } from '#lib/i18n/translations.ts';

	// Pre-sign-in language picker (STO-161); same options as Account → Language.
	const LANGUAGES: { value: Locale; label: string }[] = [
		{ value: 'en', label: 'English' },
		{ value: 'fr', label: 'Français' }
	];
</script>

<div class="language-switch" role="group" aria-label={t('account.language')}>
	{#each LANGUAGES as lang (lang.value)}
		<button
			type="button"
			lang={lang.value}
			class={{ active: locale.current === lang.value }}
			aria-pressed={locale.current === lang.value}
			onclick={() => locale.set(lang.value)}
		>
			{lang.label}
		</button>
	{/each}
</div>

<style>
	.language-switch {
		align-self: flex-end;
		display: flex;
		border: 1px solid var(--line);
		border-radius: 8px;
		overflow: hidden;
	}
	button {
		min-height: 44px;
		padding: 0 0.75rem;
		border: none;
		background: var(--paper-raised);
		color: var(--ink-soft);
		font-size: 0.8rem;
		font-weight: 600;
		cursor: pointer;
	}
	button.active {
		background: var(--accent);
		color: var(--paper-raised);
	}
</style>
