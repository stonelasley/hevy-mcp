/** Recursively drop null, undefined, and empty-string object fields.
 * Arrays are preserved (mapped); unknown fields pass through so Hevy API
 * additions appear rather than vanish. */
export function trim(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(trim);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry === null || entry === undefined || entry === "") continue;
      out[key] = trim(entry);
    }
    return out;
  }
  return value;
}
