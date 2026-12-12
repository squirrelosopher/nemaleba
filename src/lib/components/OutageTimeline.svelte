<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Outage } from '$lib/domain/outage';
  import { activeGroups, groupByDay, pastGroups } from '$lib/time/outageSchedule';
  import { translator } from '$lib/i18n/translator.svelte';
  import OutageRow from './OutageRow.svelte';

  // Outages under a heading per day: today and what is ahead first, and the days already
  // past behind a toggle, so an old outage is never read as a current one.
  let {
    outages,
    cityName,
    highlightedId = null,
    showsUtility = false,
    showsHistory = $bindable(false),
    empty
  }: {
    outages: Outage[];
    cityName: string;
    highlightedId?: string | null;
    // Rows from both utilities in one list need to say which one they are about.
    showsUtility?: boolean;
    showsHistory?: boolean;
    // What stands in for the upcoming days when there are none.
    empty: Snippet;
  } = $props();

  const groups = $derived(groupByDay(outages));
  const upcoming = $derived(activeGroups(groups));
  const recent = $derived(pastGroups(groups));
  const recentCount = $derived(recent.reduce((total, group) => total + group.outages.length, 0));
</script>

{#if upcoming.length === 0}
  {@render empty()}
{:else}
  {#each upcoming as group (group.date)}
    <div class="day">
      <h3>
        <span class="heading">{translator.dayHeading(group.relation, group.date)}</span>
        <span class="detail numeric">{translator.longDate(group.date)}</span>
      </h3>
      <div class="rows">
        {#each group.outages as outage (outage.id)}
          <OutageRow {outage} {cityName} {showsUtility} highlighted={outage.id === highlightedId} />
        {/each}
      </div>
    </div>
  {/each}
{/if}

{#if recent.length > 0}
  <div class="history">
    <button type="button" aria-expanded={showsHistory} onclick={() => (showsHistory = !showsHistory)}>
      {translator.t(showsHistory ? 'recentHide' : 'recentShow')}
      <span class="count numeric">{recentCount}</span>
    </button>

    {#if showsHistory}
      {#each recent as group (group.date)}
        <div class="day past">
          <h3>
            <span class="heading">{translator.dayHeading(group.relation, group.date)}</span>
            <span class="detail numeric">{translator.longDate(group.date)}</span>
          </h3>
          <div class="rows">
            {#each group.outages as outage (outage.id)}
              <OutageRow {outage} {cityName} {showsUtility} highlighted={outage.id === highlightedId} />
            {/each}
          </div>
        </div>
      {/each}
    {/if}
  </div>
{/if}

<style>
  .day + .day {
    border-top: 1px solid var(--border);
  }

  h3 {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    align-items: baseline;
    gap: 9px;
    margin: 0;
    padding: 11px 16px;
    background: var(--surface-sunken);
    border-bottom: 1px solid var(--border);
  }

  .heading {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .detail {
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-faint);
  }

  .past h3 .heading {
    color: var(--ink-muted);
  }

  .history {
    margin-top: auto;
    border-top: 1px solid var(--border);
  }

  .history > button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 48px;
    padding: 12px 16px;
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-muted);
  }

  .history > button:hover {
    color: var(--ink);
    background: var(--surface-sunken);
  }

  .count {
    padding: 0 6px;
    border-radius: 999px;
    background: var(--surface-sunken);
    border: 1px solid var(--border);
    font-size: 11px;
    font-weight: 600;
  }
</style>
