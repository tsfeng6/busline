import type { ServerSearchResult } from '../server/searchIndex';
import type { OfflineQuestion } from './offlineGame';
import type { MemoryRoute } from './memoryRoute';

export const dailyModes = ['line','station','accessibility','memory','freehand'] as const;
export const dailyTitles = ['猜线路 · 无底图填空','猜站点 · 线路底图填空','看通达度猜站点 · 填空','记忆默绘','记忆手绘'];
export const dailySeconds = [300,300,300,900,900];
export type DailyPick = Exclude<ServerSearchResult,{type:'city'}>;
export type DailyPlan = {date:string;city:string;picks:DailyPick[]};
export type DailyQuestion = OfflineQuestion & {route?:MemoryRoute};
export const dailyStart = (date:string) => Date.parse(date+'T00:00:00+08:00');
