import type { StopType } from './cityDatasetV2';

export const UNNAMED_HAIL_STOP = '无名招呼站';

export function resolveStopName(value: string, type?: StopType) {
  return value.trim() || (type === 'hail' ? UNNAMED_HAIL_STOP : '');
}

export const AUTO_HAIL_STOP_RE = /^招呼站\d*$/;

export function isAutoHailStopName(name?: string | null): boolean {
  return AUTO_HAIL_STOP_RE.test(String(name ?? '').trim());
}

/**
 * Returns the user-visible stop name. For auto-generated hail index names
 * (招呼站1, 招呼站2, ...), returns empty string so UI shows only the 招呼站 badge.
 */
export function visibleStopName(name?: string | null, stopType?: StopType): string {
  const trimmed = String(name ?? '').trim();
  if (!trimmed) return '';
  if ((stopType === 'hail' || !stopType) && isAutoHailStopName(trimmed)) {
    return stopType === 'hail' ? '' : trimmed;
  }
  return trimmed;
}

export function nextHailStopName(existingNames: Iterable<string>): string {
  const used = new Set<number>();
  for (const name of existingNames) {
    const m = /^招呼站(\d+)$/.exec(String(name ?? '').trim());
    if (m) used.add(Number(m[1]));
  }
  let n = 1;
  while (used.has(n)) n++;
  return `招呼站${n}`;
}

/**
 * Detects if a raw stop name contains "招呼站", strips the redundant text,
 * and returns whether it is a hail stop plus any remaining real stop name
 * (empty string means it should be assigned an indexed 招呼站N name).
 */
export function parseHailStopName(rawName: string): { isHail: boolean; cleanedName: string } {
  const raw = String(rawName ?? '').trim();
  if (raw === UNNAMED_HAIL_STOP) return { isHail: true, cleanedName: raw };
  if (!raw || !raw.includes('招呼站')) {
    return { isHail: false, cleanedName: raw };
  }
  // Handle "招呼站(望江花园)" / "招呼站（尼葛中路）" -> "望江花园" / "尼葛中路"
  const prefixParen = /^招呼站\s*[（(]([^()（）]+)[）)]$/.exec(raw);
  if (prefixParen) {
    const inner = prefixParen[1].trim();
    if (inner && !/^\d+$/.test(inner)) {
      return { isHail: true, cleanedName: inner };
    }
    return { isHail: true, cleanedName: '' };
  }
  const cleaned = raw
    .replace(/[（(]\s*招呼站\d*\s*[）)]/g, '')
    .replace(/招呼站\d*/g, '')
    .replace(/[（(]\s*[）)]/g, '')
    .replace(/^[\s·\-—–:：、/]+|[\s·\-—–:：、/]+$/g, '')
    .trim();
  if (!cleaned || /^\d+$/.test(cleaned)) {
    return { isHail: true, cleanedName: '' };
  }
  return { isHail: true, cleanedName: cleaned };
}
