/**
 * OPTIONAL routing lookup. The core calculator never needs it.
 *
 * Routing providers need secret API keys, and keys must never ship in browser code. So the
 * app only talks to a proxy that YOU host (it holds the key server-side). Set
 *   VITE_ROUTING_PROXY_URL=https://your-proxy.example/route
 * and the proxy must answer GET ?from=<text>&to=<text> with JSON { "miles": number, "minutes": number }.
 * Without that variable the "look up miles" button is hidden and distances are manual.
 */

export interface RouteResult {
  miles: number;
  minutes: number | null;
}

export function routingEndpoint(): string | null {
  const url = (import.meta.env?.VITE_ROUTING_PROXY_URL as string | undefined)?.trim();
  return url ? url : null;
}

export const isRoutingConfigured = (): boolean => routingEndpoint() !== null;

export async function lookupRoute(
  from: string,
  to: string,
  endpoint: string | null = routingEndpoint(),
  fetchImpl: typeof fetch = fetch,
): Promise<RouteResult> {
  if (!endpoint) throw new Error('No routing service is configured.');
  if (!from.trim() || !to.trim()) throw new Error('Enter both a pickup and a destination.');
  const url = new URL(endpoint, typeof window !== 'undefined' ? window.location.href : 'http://localhost');
  url.searchParams.set('from', from.trim());
  url.searchParams.set('to', to.trim());
  const res = await fetchImpl(url.toString());
  if (!res.ok) throw new Error(`Routing service error (${res.status}).`);
  const data = (await res.json()) as Partial<RouteResult>;
  if (typeof data.miles !== 'number' || !Number.isFinite(data.miles) || data.miles < 0) {
    throw new Error('Routing service returned an invalid distance.');
  }
  const minutes = typeof data.minutes === 'number' && Number.isFinite(data.minutes) && data.minutes >= 0 ? data.minutes : null;
  return { miles: data.miles, minutes };
}
