// ============================================
// Alladin – Short-lived cache for scraped pages
// ============================================
// One analysis needs the same page for the profile, the metrics and the
// history. Sharing the request keeps that to a single download.
// ============================================

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 200;

const entries = new Map<string, { expires: number; value: Promise<unknown> }>();

/** Runs `load` once per key until the time is up. Failed loads (null) are not kept. */
export function cached<T>(key: string, load: () => Promise<T | null>, ttlMs = DEFAULT_TTL_MS): Promise<T | null> {
  const hit = entries.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as Promise<T | null>;

  const value = load();
  entries.delete(key);
  entries.set(key, { expires: Date.now() + ttlMs, value });
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);

  const forget = () => {
    if (entries.get(key)?.value === value) entries.delete(key);
  };
  value.then((result) => result === null && forget(), forget);
  return value;
}
