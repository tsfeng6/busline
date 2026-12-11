import type { BusLine } from '../types';
import type { EditDelta } from '../utils/routeEditClient';

export type RouteComparison = { old: BusLine | null; proposed: BusLine | null; kind?: EditDelta['kind']; baselineChanged: boolean; options?: { target: string; name: string }[]; replacement?: string | null; revision?: string };
export type EditorTab = 'draw' | 'review';

export type EditorDrawer = 'import' | 'orders' | 'application' | 'submit';
