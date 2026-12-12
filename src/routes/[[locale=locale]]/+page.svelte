<script lang="ts">
  import CityMarquee from '$lib/components/CityMarquee.svelte';
  import CitySearch from '$lib/components/CitySearch.svelte';
  import MetaTags from '$lib/components/MetaTags.svelte';
  import TodaySummary from '$lib/components/TodaySummary.svelte';
  import HistorySummary from '$lib/components/HistorySummary.svelte';
  import { onMount } from 'svelte';
  import { translator } from '$lib/i18n/translator.svelte';
  import { isStaleAt, staleSourcesAcross } from '$lib/data/freshness';
  import { summaryOn } from '$lib/data/overview';
  import { todayInBelgrade } from '$lib/time/serbianCalendar';

  let { data } = $props();

  const CLOCK_TICK_MS = 60_000;

  // Zero until mounted, so the prerendered page and its hydration agree and make no
  // claim that depends on when it is read. After that the reader's clock decides which
  // days are still ahead and whether the data has gone stale.
  let now = $state(0);

  onMount(() => {
    const refresh = () => (now = Date.now());
    refresh();
    const timer = setInterval(refresh, CLOCK_TICK_MS);
    return () => clearInterval(timer);
  });

  const today = $derived(now === 0 ? data.registry.summary.date : todayInBelgrade(new Date(now)));
  const summary = $derived(summaryOn(data.registry.summary, today));
  const gaps = $derived(data.registry.unavailable ?? []);
</script>

<MetaTags
  title={translator.t('metaHomeTitle')}
  description={translator.t('metaHomeDescription')}
/>

<div class="shell hero">
  <p class="eyebrow">{translator.t('tagline')}</p>

  <h1>
    {translator.t('heroLead')}
    <span class="power">{translator.t('heroWordPower')}</span>
    {translator.t('heroConjunction')}
    <span class="water">{translator.t('heroWordWater')}</span>?
  </h1>

  <p class="lede">
    <span>{translator.t('heroLedePrimary')}</span>
    <span>{translator.t('heroLedeSecondary')}</span>
  </p>

  <div class="finder">
    <CitySearch cities={data.registry.cities} />
  </div>
</div>

<div class="shell strip">
  <CityMarquee cities={data.registry.cities} />
</div>

<div class="shell">
  <TodaySummary
    {summary}
    cities={data.registry.cities}
    {gaps}
    staleSources={staleSourcesAcross(gaps, now)}
    datasetStale={isStaleAt(data.registry.generatedAt, now)}
    generatedAt={data.registry.generatedAt}
    providers={data.registry.providers}
  />
  <HistorySummary
    history={data.registry.history ?? []}
    {today}
    heading={translator.t('historyHeading')}
  />
</div>

<style>
  .hero {
    padding-top: 68px;
  }

  h1 {
    margin: 12px 0 0;
    font-size: clamp(34px, 6vw, 46px);
    letter-spacing: -0.035em;
    text-wrap: balance;
  }

  h1 .power {
    color: var(--power);
  }

  h1 .water {
    color: var(--water);
  }

  .lede {
    margin: 12px 0 0;
    font-size: 16px;
    color: var(--ink-muted);
    text-wrap: pretty;
  }

  .lede span {
    display: block;
  }

  .finder {
    margin-top: 30px;
    max-width: 520px;
  }

  .strip {
    margin-top: 18px;
  }

  @media (max-width: 560px) {
    .hero {
      padding-top: 44px;
    }
  }
</style>
