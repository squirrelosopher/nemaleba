<script lang="ts">
  import { PUBLIC_SITE_ORIGIN } from '$env/static/public';
  import { Locale } from '$lib/i18n/locale';
  import { localePath, pathWithoutLocale } from '$lib/i18n/routing';
  import { translator } from '$lib/i18n/translator.svelte';

  let { title, description }: { title: string; description: string } = $props();

  const OPEN_GRAPH_LOCALE: Record<Locale, string> = {
    [Locale.Cyrillic]: 'sr_RS',
    [Locale.Latin]: 'sr_RS',
    [Locale.English]: 'en_US'
  };

  // The same address the canonical link names. `page.url.pathname` already carries the base
  // path that PUBLIC_SITE_ORIGIN ends in on project Pages, so joining the two gave
  // /nemaleba/nemaleba/..., a 404 that link previews then scraped.
  const url = $derived(
    PUBLIC_SITE_ORIGIN
      ? `${PUBLIC_SITE_ORIGIN}${localePath(pathWithoutLocale(), translator.current)}`
      : null
  );
  const image = $derived(PUBLIC_SITE_ORIGIN ? `${PUBLIC_SITE_ORIGIN}/og.png` : null);
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={description} />

  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="nemaleba.rs" />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  <meta property="og:locale" content={OPEN_GRAPH_LOCALE[translator.current]} />

  {#if url}
    <meta property="og:url" content={url} />
  {/if}

  {#if image}
    <meta property="og:image" content={image} />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="nemaleba.rs" />
    <meta name="twitter:image" content={image} />
  {/if}

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={title} />
  <meta name="twitter:description" content={description} />
</svelte:head>
