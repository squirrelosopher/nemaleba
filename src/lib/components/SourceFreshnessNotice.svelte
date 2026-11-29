<script lang="ts">
  import { CircleAlert } from '@lucide/svelte';
  import type { Provider } from '$lib/domain/provider';
  import type { SourceGap } from '$lib/domain/city';
  import { translator } from '$lib/i18n/translator.svelte';

  let {
    datasetStale,
    generatedAt,
    gaps,
    providers,
    preview
  }: {
    datasetStale: boolean;
    generatedAt: string;
    gaps: SourceGap[];
    providers: Provider[];
    preview: boolean;
  } = $props();

  const providerById = $derived(new Map(providers.map((provider) => [provider.id, provider])));

  function formatted(timestamp: string): string {
    return new Date(timestamp).toLocaleString(translator.htmlLang, {
      timeZone: 'Europe/Belgrade',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit'
    });
  }
</script>

{#if datasetStale || gaps.length > 0}
  <div class="notice" role="status">
    <CircleAlert size={16} strokeWidth={2.1} aria-hidden="true" />
    <div>
      {#if preview}<p><strong>{translator.t('stalePreview')}</strong></p>{/if}
      {#if datasetStale}
        <p>{translator.t('datasetStale', { date: formatted(generatedAt) })}</p>
      {:else}
        {#each gaps as gap (gap.providerId)}
          {@const provider = providerById.get(gap.providerId)}
          {@const source = provider ? translator.providerName(provider) : gap.providerId}
          <p>
            {translator.t(gap.lastReadAt ? 'sourceStale' : 'sourceReadUnknown', {
              source,
              date: gap.lastReadAt ? formatted(gap.lastReadAt) : ''
            })}
          </p>
        {/each}
      {/if}
    </div>
  </div>
{/if}

<style>
  .notice {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    margin-bottom: 10px;
    padding: 10px 12px;
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink-muted);
    background: var(--surface-sunken);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }

  .notice > :global(svg) {
    flex: none;
    margin-top: 1px;
  }

  p {
    margin: 0;
  }

  p + p {
    margin-top: 3px;
  }
</style>
