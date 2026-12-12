<script lang="ts">
  import { tick } from 'svelte';
  import type { Outage } from '$lib/domain/outage';
  import type { Utility } from '$lib/domain/utility';
  import { groupByDay, pastGroups } from '$lib/time/outageSchedule';
  import { translator } from '$lib/i18n/translator.svelte';
  import EmptyState from './EmptyState.svelte';
  import OutageTimeline from './OutageTimeline.svelte';

  let {
    outages,
    utility,
    cityName,
    highlightedId = null,
    unwatched = false,
    unverified = false
  }: {
    outages: Outage[];
    utility: Utility;
    cityName: string;
    highlightedId?: string | null;
    unwatched?: boolean;
    unverified?: boolean;
  } = $props();

  let showsHistory = $state(false);
  let panel = $state<HTMLElement | null>(null);

  const recent = $derived(pastGroups(groupByDay(outages)));

  const isHighlightPast = $derived(
    highlightedId !== null &&
      recent.some((group) => group.outages.some((outage) => outage.id === highlightedId))
  );

  // An outage that already happened lives behind the history toggle, so a notification
  // opened late would otherwise land on a row nobody can see.
  $effect(() => {
    if (isHighlightPast) {
      showsHistory = true;
    }
  });

  $effect(() => {
    const id = highlightedId;

    if (!id || !panel) {
      return;
    }

    // Waits for the utility switch and the history toggle above to render their rows.
    tick().then(() => {
      panel
        ?.querySelector(`[data-outage-id="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  });
</script>

<section class="panel" bind:this={panel}>
  <OutageTimeline {outages} {cityName} {highlightedId} bind:showsHistory>
    {#snippet empty()}
      <EmptyState
        title={translator.t(unverified ? 'dataUnverified' : unwatched ? 'panelUnwatchedTitle' : 'panelEmptyTitle')}
        detail={translator.t(unverified ? 'dataUnverifiedDetail' : unwatched ? 'panelUnwatchedDetail' : 'panelEmptyDetail')}
        wraps={unwatched || unverified}
        {unverified}
        {unwatched}
      />
    {/snippet}
  </OutageTimeline>
</section>

<style>
  .panel {
    position: relative;
    display: flex;
    flex-direction: column;
    height: var(--table-height);
    margin-top: 10px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow-y: auto;
  }
</style>
