export const stationGroupRadius = 500;

/** Station identity for aggregating stops. Parenthesized qualifiers are part of
 * the name: "A" and "A(B)" are different stops even when they share coordinates. */
export function stopNameKey(name: string | null | undefined): string {
  return String(name ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/公交(?:车)?站/g, '')
    .replace(/-\d+$/, '')
    .replace(/\(\s*\)/g, '');
}

// Short-turn service annotations belong to the route, not to a new stop
// snapped onto its platform. Keep the original label for editing and review.
export function platformStopName(name: string) {
  const text = name.trim();
  return text.replace(/\s*[（(]\s*区间站?\s*[）)]$/, '').trim() || text;
}

export function platformNameKey(name?: string | null) {
  return stopNameKey(platformStopName(name ?? ''));
}
