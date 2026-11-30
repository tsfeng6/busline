import type { BusLine } from '../types';
import type { BusPlan, PlannerPoint, PlannerStep } from './busPlanner';
import { CITY_BVPK_BLOCK_LIMIT, openBvpk, type BrotliDecode } from './cityBvpk';
import { decodeBrowserBrotli } from './browserBrotli';
import { distanceMeters, type Point } from './localTransit';
import { plannerTilePoint, type PlannerTileRide } from './plannerTileData';
import { plannerRideStep } from './savedBusPlanner';

export function queryPlannerTiles(base: string, from: PlannerPoint, to: PlannerPoint, walkingLimit: number,
  excluded: string[], signal: AbortSignal) {
  return new Promise<PlannerTileRide[] | null>((resolve) => {
    if (signal.aborted || typeof Worker === 'undefined') { resolve(null); return; }
    let worker: Worker;
    try { worker = new Worker(new URL('../workers/plannerTile.worker.ts', import.meta.url), { type: 'module' }); }
    catch { resolve(null); return; }
    const finish = (result: PlannerTileRide[] | null) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      resolve(result);
    };
    const abort = () => finish(null);
    const timer = setTimeout(abort, 30_000);
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<PlannerTileRide[] | null>) => finish(data);
    worker.onerror = abort;
    worker.postMessage({ base, from, to, walkingLimit, excluded });
  });
}

export async function finishPlannerTilePlan(
  base: string, from: PlannerPoint, to: PlannerPoint, rides: PlannerTileRide[], walkingLimit: number,
  verify: (from: Point, to: Point) => Promise<PlannerStep | null>,
  readCityLines: (city: string) => Promise<BusLine[]>, signal: AbortSignal,
  transport: typeof fetch = (url, init) => globalThis.fetch(url, init),
  decompress: BrotliDecode = decodeBrowserBrotli,
): Promise<BusPlan | null> {
  if (!rides.length || signal.aborted) return null;
  const walkingSteps = new Map<number, PlannerStep>();
  let walking = 0, previous = from.location;
  for (let index = 0; index <= rides.length; index++) {
    if (signal.aborted) return null;
    const ride = rides[index];
    const next: Point = ride ? [ride.board[0], ride.board[1]] : to.location;
    if (plannerTilePoint(previous) !== plannerTilePoint(next)) {
      const step = await verify(previous, next);
      if (!step || signal.aborted || walking + step.distance > walkingLimit) return null;
      walking += step.distance;
      const fromName = index ? rides[index - 1].alight[2] : from.name;
      const toName = ride ? ride.board[2] : to.name;
      walkingSteps.set(index, { ...step, instruction: `步行至${toName}`, from: previous, to: next, fromName, toName });
    }
    if (ride) previous = [ride.alight[0], ride.alight[1]];
  }

  const packs = new Map<string, Promise<Awaited<ReturnType<typeof openBvpk>>>>();
  const legacy = new Map<string, Promise<BusLine[]>>();
  const getLine = async (ride: PlannerTileRide) => {
    if (ride.geometry) {
      const [digest, bytes, sequence] = ride.geometry;
      if (!/^[a-f0-9]{64}$/.test(digest) || !Number.isInteger(bytes) || bytes < 15 || bytes > CITY_BVPK_BLOCK_LIMIT) throw Error('规划轨迹索引无效。');
      const path = `city-data/v1/${encodeURIComponent(ride.city)}/bvpk/${digest}.bvpk`;
      let task = packs.get(path);
      if (task) packs.delete(path);
      else {
        task = (async () => {
          const response = await transport(new URL(path, base), { signal, cache: 'force-cache', redirect: 'error' });
          if (!response.ok || Number(response.headers.get('Content-Length')) > bytes) throw Error('规划轨迹缺失。');
          const content = new Uint8Array(await response.arrayBuffer());
          if (content.byteLength !== bytes) throw Error('规划轨迹长度无效。');
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', content));
          if (Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') !== digest) throw Error('规划轨迹校验失败。');
          return openBvpk(content, decompress);
        })();
      }
      packs.set(path, task);
      if (packs.size > 6) packs.delete(packs.keys().next().value!);
      return (await task).route(sequence);
    }
    let task = legacy.get(ride.city);
    if (task) legacy.delete(ride.city);
    else task = readCityLines(ride.city);
    legacy.set(ride.city, task);
    if (legacy.size > 3) legacy.delete(legacy.keys().next().value!);
    const lines = await task;
    return lines.find(line => line.id === ride.id && line.name === ride.line);
  };
  const steps: PlannerStep[] = [];
  const appendRide = (ride: PlannerTileRide, line: BusLine | undefined, index: number) => {
    if (signal.aborted) return null;
    if (!line || line.name !== ride.line || (ride.id && line.id !== ride.id)) return null;
    const step = plannerRideStep({ ...line, city: line.city || ride.city }, ride.from, ride.to);
    if (!step?.from || !step.to || distanceMeters(step.from, [ride.board[0], ride.board[1]]) > 1
      || distanceMeters(step.to, [ride.alight[0], ride.alight[1]]) > 1) return null;
    const walk = walkingSteps.get(index);
    if (walk) steps.push(walk);
    steps.push(step);
    return step;
  };
  for (let offset = 0; offset < rides.length; offset += 4) {
    if (signal.aborted) return null;
    const group = rides.slice(offset, offset + 4);
    const lines = await Promise.all(group.map(getLine));
    if (!group.every((ride, index) => appendRide(ride, lines[index], offset + index))) return null;
  }
  const finalWalk = walkingSteps.get(rides.length);
  if (finalWalk) steps.push(finalWalk);
  return signal.aborted ? null : { steps, walking, buses: rides.length, time: 0, distance: steps.reduce((total, step) => total + step.distance, 0) };
}
