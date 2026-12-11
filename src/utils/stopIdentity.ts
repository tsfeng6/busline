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
