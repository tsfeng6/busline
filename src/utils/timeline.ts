import { formatOperatingTime } from './operatingHours';
export type OperatingRange = { start: number; end: number };
export function parseOperatingRange(line: { stime?: unknown; etime?: unknown }): OperatingRange | null {
  const first = formatOperatingTime(line.stime), last = formatOperatingTime(line.etime);
  if (!first || !last) return null;
  const start = Number(first.slice(0, 2)) * 60 + Number(first.slice(3));
  const end = Number(last.slice(0, 2)) * 60 + Number(last.slice(3));
  return { start, end };
}
export function isRangeOperating(range: OperatingRange, minute: number): boolean {
  return range.start <= range.end
    ? minute >= range.start && minute <= range.end
    : minute >= range.start || minute <= range.end;
}
export function isLineOperating(line: { stime?: unknown; etime?: unknown }, minute: number): boolean | null {
  const range = parseOperatingRange(line);
  if (!range) return null;
  return isRangeOperating(range, minute);
}
export function formatTimelineMinute(minute: number): string {
  const wholeMinute = Math.floor(minute);
  return `${String(Math.floor(wholeMinute / 60)).padStart(2, '0')}:${String(wholeMinute % 60).padStart(2, '0')}`;
}

export interface TimelineOverlayEntry {
  line: { stime?: unknown; etime?: unknown };
  overlay: { show: () => void; hide: () => void };
  visible: boolean;
}
/** Keep existing geometry; only update directions whose operating state changed. */
export function updateTimelineVisibility(entries: TimelineOverlayEntry[], minute: number): void {
  for (const entry of entries) {
    // Missing timetable metadata must not make an otherwise valid route vanish.
    const visible = isLineOperating(entry.line, minute) !== false;
    if (visible === entry.visible) continue;
    if (visible) entry.overlay.show(); else entry.overlay.hide();
    entry.visible = visible;
  }
}
