import { readSubscriptions } from '../devApiServer';
import {
  normalisePreferences,
  type NotificationPreferences
} from '../../src/lib/notifications/preferences';

const REQUEST_TIMEOUT_MS = 15_000;

export interface Subscriber {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  preferences: NotificationPreferences;
}

export interface SubscriberDirectory {
  subscribersOf(cityId: string): Promise<Subscriber[]>;
  subscribedCities(): Promise<string[]>;
  forget(endpoint: string): Promise<void>;
}

export class LocalSubscriberDirectory implements SubscriberDirectory {
  async subscribersOf(cityId: string): Promise<Subscriber[]> {
    const stored = await readSubscriptions();

    return stored
      .filter((entry) => entry.cities.includes(cityId))
      .map((entry) => ({
        ...(entry.subscription as Omit<Subscriber, 'preferences'>),
        preferences: normalisePreferences(entry.preferences)
      }));
  }

  async subscribedCities(): Promise<string[]> {
    const stored = await readSubscriptions();
    return [...new Set(stored.flatMap((entry) => entry.cities))];
  }

  async forget(): Promise<void> {
    return;
  }
}

export class RemoteSubscriberDirectory implements SubscriberDirectory {
  constructor(
    private readonly origin: string,
    private readonly token: string
  ) {}

  async subscribersOf(cityId: string): Promise<Subscriber[]> {
    const rows = await this.request<Subscriber[]>(
      `/subscribers?city=${encodeURIComponent(cityId)}`
    );

    return rows.map((row) => ({ ...row, preferences: normalisePreferences(row.preferences) }));
  }

  async subscribedCities(): Promise<string[]> {
    return this.request<string[]>('/subscribers/cities');
  }

  async forget(endpoint: string): Promise<void> {
    await this.request(`/subscribers?endpoint=${encodeURIComponent(endpoint)}`, 'DELETE');
  }

  private async request<T>(path: string, method = 'GET'): Promise<T> {
    const response = await fetch(`${this.origin}${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });

    if (!response.ok) {
      throw new Error(`subscriber directory ${response.status} for ${path}`);
    }

    return (await response.json()) as T;
  }
}

export function createDirectory(): SubscriberDirectory {
  const origin = process.env.PUSH_ADMIN_ORIGIN;
  const token = process.env.PUSH_ADMIN_TOKEN;

  if (origin && token) {
    return new RemoteSubscriberDirectory(origin, token);
  }

  // The local directory is the dev server's own file. In CI it is always empty, and falling
  // back to it sent nobody anything while the run said it had gone well.
  if (process.env.CI) {
    throw new Error('PUSH_ADMIN_ORIGIN and PUSH_ADMIN_TOKEN are needed to know whom to notify');
  }

  return new LocalSubscriberDirectory();
}
