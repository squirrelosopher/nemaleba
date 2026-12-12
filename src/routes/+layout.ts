import { browser } from '$app/environment';
import { base } from '$app/paths';
import { loadRegistry, REGISTRY_DEPENDENCY } from '$lib/data/outageRepository';
import type { Registry } from '$lib/domain/city';
import type { LayoutLoad } from './$types';

export const prerender = true;
export const trailingSlash = 'always';

// The last registry this tab read. A refresh that fails -- a phone between masts -- keeps
// it rather than turning the whole page into an error.
let held: { registry: Registry; loadedAt: number } | null = null;

export const load: LayoutLoad = async ({ fetch, depends }) => {
  depends(REGISTRY_DEPENDENCY);

  try {
    const loaded = { registry: await loadRegistry(fetch, base), loadedAt: Date.now() };

    if (browser) {
      held = loaded;
    }

    return loaded;
  } catch (failure) {
    if (browser && held) {
      return held;
    }

    throw failure;
  }
};
