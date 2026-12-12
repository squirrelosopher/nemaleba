<script lang="ts">
  import { CircleAlert, CircleCheck, CircleDashed } from '@lucide/svelte';
  let {
    title,
    detail,
    wraps = false,
    unverified = false,
    unwatched = false
  }: {
    title: string;
    detail: string;
    wraps?: boolean;
    unverified?: boolean;
    unwatched?: boolean;
  } = $props();
</script>

<!-- The green check says "nothing is off". Where no source is read, or none exists, the
     site has not looked, and the mark says that instead. -->
<div class="empty" class:unverified={unverified || unwatched}>
  {#if unverified}
    <CircleAlert size={22} strokeWidth={1.8} />
  {:else if unwatched}
    <CircleDashed size={22} strokeWidth={1.8} />
  {:else}
    <CircleCheck size={22} strokeWidth={1.8} />
  {/if}
  <p class="title">{title}</p>
  <p class="detail" class:wraps>{detail}</p>
</div>

<style>
  .empty {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 32px 16px;
    text-align: center;
    color: var(--ok);
  }

  .title {
    margin: 8px 0 0;
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .unverified {
    color: var(--ink-muted);
  }

  .detail {
    margin: 0;
    max-width: 100%;
    font-size: clamp(11px, 3.1vw, 13px);
    color: var(--ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .wraps {
    white-space: normal;
    overflow: visible;
    text-wrap: pretty;
  }
</style>
