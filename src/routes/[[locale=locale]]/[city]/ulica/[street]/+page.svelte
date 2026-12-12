<script lang="ts">
  import { onMount } from 'svelte';
  import { ArrowLeft } from '@lucide/svelte';
  import MetaTags from '$lib/components/MetaTags.svelte';
  import OutageTimeline from '$lib/components/OutageTimeline.svelte';
  import SourceFreshnessNotice from '$lib/components/SourceFreshnessNotice.svelte';
  import { addressCandidates, foldForMatching } from '$lib/address/addressText';
  import { isStaleAt, staleGapsFor } from '$lib/data/freshness';
  import { href } from '$lib/i18n/routing';
  import { translator } from '$lib/i18n/translator.svelte';

  let { data } = $props();

  const CLOCK_TICK_MS = 60_000;

  const city = $derived(data.dataset.city);

  // Zero until mounted, as on the city page: what the page was rendered with makes no
  // claim about when it is read, and the reader's clock takes over once it is up.
  let now = $state(0);

  onMount(() => {
    const refresh = () => (now = Date.now());
    refresh();
    const timer = setInterval(refresh, CLOCK_TICK_MS);
    return () => clearInterval(timer);
  });

  const datasetStale = $derived(isStaleAt(data.registry.generatedAt, now));
  const staleGaps = $derived(staleGapsFor(data.registry, city.id, now));

  // Any source for this city that the last run could not read, however briefly. The city
  // page marks its tiles unverified on the same condition; here it qualifies the list.
  const unverified = $derived(
    datasetStale || (data.registry.unavailable ?? []).some((gap) => gap.cityIds.includes(city.id))
  );
  const folded = $derived(foldForMatching(data.street));

  // The same question the collector asks of the same text, in the browser: does this
  // announcement name the street the reader came for.
  const naming = $derived(
    data.dataset.outages.filter((outage) => {
      const text = [outage.areaLabel, ...outage.streets].join(' • ');

      return addressCandidates(text).some((candidate) => candidate === folded);
    })
  );

  const label = $derived(translator.place(data.street));
</script>

<MetaTags
  title={`${label} · ${city.nameLatin}`}
  description={translator.t('streetNamed')}
/>

<div class="shell page">
  <a class="back" href={href(`/${city.id}`)}>
    <ArrowLeft size={14} strokeWidth={2} />
    {translator.place(city.nameCyrillic)}
  </a>

  <header>
    <p class="eyebrow">{translator.t('streetHeading')}</p>
    <h1>{label}</h1>
    <p class="lede">{translator.t('streetNamed')}</p>
  </header>

  <SourceFreshnessNotice
    {datasetStale}
    generatedAt={data.registry.generatedAt}
    gaps={staleGaps}
    providers={data.registry.providers}
    preview={false}
  />

  {#if unverified}
    <p class="unverified">
      <strong>{translator.t('dataUnverified')}.</strong>
      {translator.t('streetUnverified')}
    </p>
  {/if}

  <div class="list">
    <OutageTimeline outages={naming} cityName={city.nameCyrillic} showsUtility>
      {#snippet empty()}
        <!-- Said outright rather than shown as an empty list. An announcement that
             describes its area without naming a street cannot be attributed to one, and a
             reader who reads silence here as "nothing is wrong" has been misled by us. -->
        <div class="quiet">
          <p class="lede">{translator.t('streetQuiet')}</p>
          <p class="caveat">{translator.t('streetQuietWhy')}</p>

          <a class="all" href={href(`/${city.id}`)}>
            {translator.t('streetSeeCity', { city: translator.place(city.nameCyrillic) })}
          </a>
        </div>
      {/snippet}
    </OutageTimeline>
  </div>
</div>

<style>
  .page {
    padding-top: 30px;
  }

  .back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    font-size: 12px;
    color: var(--ink-muted);
  }

  header {
    margin: 4px 0 18px;
  }

  h1 {
    margin: 6px 0 0;
    font-size: clamp(26px, 5vw, 34px);
    letter-spacing: -0.03em;
  }

  .lede {
    margin: 16px 0 0;
    font-size: 15px;
    color: var(--ink-muted);
  }

  .caveat {
    margin: 8px 0 0;
    font-size: 13px;
    color: var(--ink-faint);
    text-wrap: pretty;
  }

  .unverified {
    margin: 0 0 10px;
    font-size: 13px;
    color: var(--ink-muted);
    text-wrap: pretty;
  }

  .unverified strong {
    color: var(--ink);
  }

  /* The same frame the city page puts round its panels, so the toggle for past days
     sits where readers already know it from there. */
  .list {
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }

  .quiet {
    padding: 18px 16px 6px;
  }

  .quiet .lede {
    margin: 0;
    color: var(--ink);
  }

  .all {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: 14px;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink);
    text-decoration: underline;
    text-underline-offset: 3px;
    text-decoration-color: var(--border-strong);
  }
</style>
