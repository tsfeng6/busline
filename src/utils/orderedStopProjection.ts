import type { Point } from './localTransit';

type Stop = { location: { lng: number; lat: number } };

/** Match the whole stop sequence. A locally closer return leg may strand all later stops. */
export function orderedStopProjection(stops: readonly Stop[], path: readonly Point[]) {
  if (!stops.length || !path.length) return [];
  const n = Math.max(1, path.length - 1);
  const scale = Math.cos(path[0][1] * Math.PI / 180);
  const near = (s: Stop, p: Point) =>
    Math.abs(s.location.lng - p[0]) < 1e-4 && Math.abs(s.location.lat - p[1]) < 1e-4;
  const pinFirst = near(stops[0], path[0]);
  const pinLast = stops.length > 1 && near(stops[stops.length - 1], path[path.length - 1]);
  function fraction(i: number, j: number) {
    if (i === 0 && pinFirst) return 0;
    if (i === stops.length - 1 && pinLast) return 1;
    const a = path[j], b = path[j + 1] ?? a;
    const dx = (b[0] - a[0]) * scale, dy = b[1] - a[1];
    const { lng, lat } = stops[i].location;
    const length2 = dx * dx + dy * dy;
    return length2 ? Math.min(1, Math.max(0, ((lng - a[0]) * scale * dx + (lat - a[1]) * dy) / length2)) : 0;
  }

  // Prefix minima keep each row linear. Multiple stops can share a long segment.
  const cost = new Float64Array(n);
  const position = new Float64Array(n);
  const parents: Uint32Array[] = [];
  for (let i = 0; i < stops.length; i++) {
    const row = new Uint32Array(n);
    parents.push(row);
    let best = Infinity, index = 0;
    for (let j = 0; j < n; j++) {
      const previous = cost[j];
      const a = path[j], b = path[j + 1] ?? a;
      const t = fraction(i, j);
      const distance = (u: number) => {
        const { lng, lat } = stops[i].location;
        return Math.hypot((a[0] + (b[0] - a[0]) * u - lng) * scale, a[1] + (b[1] - a[1]) * u - lat);
      };
      const same = Math.max(t, position[j]);
      const stayCost = previous + distance(same);
      const moveCost = best + distance(t);
      const stay = stayCost < moveCost;
      row[j] = stay ? j : index;
      position[j] = stay ? same : t;
      cost[j] = i === 0 && pinFirst && j !== 0 ? Infinity : Math.min(stayCost, moveCost);
      if (previous < best) { best = previous; index = j; }
    }
  }
  let segment = n - 1;
  if (!pinLast) for (let j = 0; j < n; j++) if (cost[j] < cost[segment]) segment = j;
  const segments = new Uint32Array(stops.length);
  for (let i = stops.length - 1; i >= 0; i--) {
    segments[i] = segment;
    segment = parents[i][segment];
  }
  let t = 0;
  return stops.map((_, i) => {
    const j = segments[i], a = path[j], b = path[j + 1] ?? a;
    t = Math.max(j === segments[i - 1] ? t : 0, fraction(i, j));
    return { segment: j, lng: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t };
  });
}
