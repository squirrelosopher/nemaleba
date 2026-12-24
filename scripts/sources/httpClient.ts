// Sent as a browser's. Naming the collector and linking to it is the courtesy this
// project would rather extend, and a third of these hosts refuse it: Niš and Kladovo
// answer 403 to a self-identifying agent and 200 to Chrome, and four other sites had
// already been opted out of it one at a time before that stopped looking like the
// exception. Niš's 403 cost the whole country a day and a half of publishing, which is
// more than the courtesy is worth to a reader whose water is off.
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36';

const REQUEST_TIMEOUT_MS = 20_000;

// Gornji Milanovac and Čačak share a host that lets about one connection in three from
// GitHub's network time out, and the WordPress firewalls that refuse a run answer the next
// one. Two more tries, spaced out so they do not meet the same bad moment, cost seconds
// against a city losing its page for an hour.
const RETRY_AFTER_MS = [2_000, 6_000];

// The page with which the firewall that about ten of the waterworks share turns a visitor
// away. It comes with status 200, so where a page was expected and not JSON it was taken for
// the utility's own: Užice was reported as a site that had changed shape, on 24 December, by a
// run that had never seen it.
const WAITING_PAGE = /location\.reload\(\)[\s\S]*One moment, please/i;

// Enough of an unexpected answer to tell a firewall's page from a site under repair.
const SNIPPET_LENGTH = 120;

// A host that could not be read, as distinct from a fault in the code that reads it. The
// collector publishes through the first and still fails loudly on the second, so the two
// must not share an error type: a refused request costs one city its page for the day,
// where a parser throwing is a bug that has to stop the run.
//
// Everything the network can do belongs here -- a status the server chose, a connection
// that never opened, a timeout, and a body that is not the JSON it claimed, which is how
// a firewall's block page arrives.
export class SourceUnreachable extends Error {
  /** Whether asking again could change the answer. A 404 will still be one in six seconds. */
  readonly passing: boolean;

  constructor(message: string, options: ErrorOptions & { passing?: boolean } = {}) {
    super(message, options);
    this.passing = options.passing ?? true;
  }
}

export async function fetchText(url: string): Promise<string> {
  return persistently(() => fetchOnce(url));
}

export async function fetchJson<T>(url: string): Promise<T> {
  return persistently(async () => {
    const body = await fetchOnce(url);

    try {
      return JSON.parse(body) as T;
    } catch {
      throw new SourceUnreachable(`response was not JSON for ${url}: "${snippet(body)}"`);
    }
  });
}

async function persistently<T>(attempt: () => Promise<T>): Promise<T> {
  for (const delay of RETRY_AFTER_MS) {
    try {
      return await attempt();
    } catch (error) {
      if (!(error instanceof SourceUnreachable) || !error.passing) {
        throw error;
      }

      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  return attempt();
}

function snippet(body: string): string {
  return body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SNIPPET_LENGTH);
}

async function fetchOnce(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new SourceUnreachable(`${response.status} ${response.statusText} for ${url}`, {
        passing: response.status >= 500 || response.status === 429 || response.status === 403
      });
    }

    const buffer = await response.arrayBuffer();
    const body = new TextDecoder('utf-8').decode(buffer).replace(/^\uFEFF/, '');

    if (WAITING_PAGE.test(body)) {
      throw new SourceUnreachable(`a firewall's waiting page came back for ${url}`);
    }

    return body;
  } catch (error) {
    if (error instanceof SourceUnreachable) {
      throw error;
    }

    throw new SourceUnreachable(`${describe(error)} for ${url}`, { cause: error });
  } finally {
    clearTimeout(timeout);
  }
}

// Node's fetch reports every network fault as "fetch failed" and puts the one that matters
// (UND_ERR_CONNECT_TIMEOUT, ECONNRESET) underneath it.
function describe(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }

  const { cause } = error;
  const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined;

  return typeof code === 'string' ? `${error.message} (${code})` : error.message;
}
