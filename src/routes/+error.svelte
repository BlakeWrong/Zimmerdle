<script lang="ts">
	import '@fontsource/gelasio/latin-700.css';
	import './game.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';

	const missing = $derived(page.status < 500);
	const code = $derived(missing ? '404' : '500');
	const action = $derived(missing ? 'Play today’s song' : 'Try again');
	// Filled in by the browser, since the server may be answering for another address.
	let path = $state('');
	onMount(() => { path = decode(location.pathname); });
	function decode(s: string) { try { return decodeURI(s); } catch { return s; } }
	const href = $derived(missing ? '/' : path || '/');
</script>

<svelte:head>
	<title>{missing ? 'Page not found' : 'Something broke'} | Zimmerdle</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="game">
	<header><a href="/" data-sveltekit-reload>Zimmerdle</a></header>
	<main>
		<div class="code">
			<span aria-hidden="true">{code[0]}</span>
			<a {href} aria-label={action} data-sveltekit-reload><svg viewBox="0 0 24 24" fill="#4caf50" aria-hidden="true"><path d="M7 3.5v17L20.5 12z" /></svg></a>
			<span aria-hidden="true">{code[2]}</span>
		</div>
		<div>
			<h1>{missing ? 'There’s no page here' : 'Something broke on our end'}</h1>
			<p class="dim">{missing ? 'The address may be mistyped, or the page may have moved.' : 'Your guesses and stats are safe. Give it a moment, then try again.'}</p>
		</div>
		{#if missing}
			<div class="path"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#ff5a5a" stroke-width="2.2" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" /></svg><span>{path}</span></div>
		{/if}
		<a class="cta" {href} data-sveltekit-reload>{action}</a>
	</main>
</div>

<style>
	.game a, .game a:hover { color: #fff; text-decoration: none; }
	header { padding: 14px 16px; border-bottom: 1px solid var(--mid); text-align: center; }
	header a { font: 700 clamp(27px, 4vw, 34px) / 1.2 Georgia, Gelasio, serif; }
	main { flex: 1; width: 100%; max-width: 560px; margin: 0 auto; padding: 32px 16px 64px; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 26px; text-align: center; }
	.code { display: flex; align-items: center; justify-content: center; gap: clamp(10px, 3vw, 20px); font-weight: 700; font-size: clamp(110px, 28vw, 180px); line-height: 1; }
	.code a { width: 0.78em; height: 0.78em; border: 0.055em solid #fff; border-radius: 50%; display: grid; place-items: center; }
	.code a:hover { background: #2a2a2a; }
	.code svg { width: 52%; height: 52%; }
	h1 { font-size: 26px; line-height: 1.25; }
	.game h1 { margin-bottom: 8px; }
	.path { width: 100%; min-height: 46px; padding: 8px 14px; border: 1px solid var(--bad); display: flex; gap: 10px; align-items: center; text-align: left; }
	.path svg { flex: none; }
	.path span { min-width: 0; overflow-wrap: anywhere; }
	.cta { min-height: 46px; padding: 11px 18px; background: var(--good); }
	.cta:hover { background: #176604; }
</style>
