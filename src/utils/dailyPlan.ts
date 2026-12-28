import type { ServerSearchResult } from '../server/searchIndex';
import type { OfflineQuestion } from './offlineGame';
import type { MemoryRoute } from './memoryRoute';
import { distanceMeters, type Point } from './localTransit';

export const dailyModes = ['line','station','accessibility','memory','freehand'] as const;
export const dailyTitles = ['猜线路 · 无底图填空','猜站点 · 线路底图填空','看通达度猜站点 · 填空','记忆默绘','记忆手绘'];
export const DAILY_QUESTION_SECONDS = 1800;
export const dailySeconds = [
  DAILY_QUESTION_SECONDS,
  DAILY_QUESTION_SECONDS,
  DAILY_QUESTION_SECONDS,
  DAILY_QUESTION_SECONDS,
  DAILY_QUESTION_SECONDS,
];
export const DAILY_MAX_SCORE = 1000;
export const DAILY_QUESTION_MAX = 200;
export const DAILY_ACCURACY_MAX = 160;
export const DAILY_SPEED_MAX = 40;
export const DAILY_SPEED_GRACE_MS = 15_000;

export type DailyPick = Exclude<ServerSearchResult,{type:'city'}>;
export type DailyPlan = {date:string;city:string;picks:DailyPick[];description?:string};
export type DailyQuestion = OfflineQuestion & {route?:MemoryRoute};
export type DailyGradeResult = {
  score: number;
  qualityScore: number;
  speedBonus: number;
  exact: boolean;
  distanceMeters: number | null;
  totalScore?: number;
};

export const dailyStart = (date:string) => Date.parse(date+'T00:00:00+08:00');

export function dailySpeedRatio(elapsedMs: number, limitSeconds = DAILY_QUESTION_SECONDS): number {
  const limitMs = limitSeconds * 1000;
  if (!Number.isFinite(elapsedMs) || elapsedMs <= DAILY_SPEED_GRACE_MS) return 1;
  if (elapsedMs >= limitMs) return 0;
  return Math.max(0, Math.min(1, (limitMs - elapsedMs) / (limitMs - DAILY_SPEED_GRACE_MS)));
}

export function dailyQuestionScore(quality: number, elapsedMs: number, limitSeconds = DAILY_QUESTION_SECONDS) {
  const q = Number.isFinite(quality) ? Math.max(0, Math.min(1, quality)) : 0;
  if (q <= 0) return { score: 0, qualityScore: 0, speedBonus: 0 };
  const speed = dailySpeedRatio(elapsedMs, limitSeconds);
  const qualityScore = Math.round(q * DAILY_ACCURACY_MAX);
  const speedBonus = Math.round(q * DAILY_SPEED_MAX * speed);
  const score = Math.min(DAILY_QUESTION_MAX, qualityScore + speedBonus);
  return { score, qualityScore, speedBonus };
}

export function dailyDistanceQuality(meters: number, kind: 'line' | 'station'): number {
  if (!Number.isFinite(meters) || meters < 0) return 0;
  if (meters <= 30) return 1;
  const maxMeters = kind === 'line' ? 15_000 : 12_000;
  if (meters >= maxMeters) return 0;
  const decay = kind === 'line' ? 2500 : 2000;
  return Math.exp(-meters / decay);
}

function samplePath(path: Point[], count = 25): Point[] {
  if (path.length <= count) return path;
  const result: Point[] = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.round((i * (path.length - 1)) / (count - 1));
    result.push(path[idx]);
  }
  return result;
}

export function routeDistanceBetween(pathA: Point[], pathB: Point[]): number {
  if (!pathA.length || !pathB.length) return Infinity;
  const a = samplePath(pathA);
  const b = samplePath(pathB);
  const meanNearest = (from: Point[], to: Point[]) => {
    let sum = 0;
    for (const p of from) {
      let best = Infinity;
      for (const q of to) {
        const d = distanceMeters(p, q);
        if (d < best) best = d;
      }
      sum += best;
    }
    return sum / from.length;
  };
  return (meanNearest(a, b) + meanNearest(b, a)) / 2;
}
