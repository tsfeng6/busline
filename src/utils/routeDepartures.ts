/** Accept 24-hour departure times and store each distinct minute once. */
export function normalizeRouteDepartures(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap(entry => {
    if (typeof entry !== 'string') return [];
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(entry.trim());
    return match ? [match[1].padStart(2, '0') + ':' + match[2]] : [];
  }))].sort();
}
