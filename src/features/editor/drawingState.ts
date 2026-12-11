import type { DrawingEdgePosition, DrawnEdge, DrawnNode } from '../../utils/routeDrawingGraph';

export type DrawingHistoryEntry = {
  points: DrawnNode[];
  edges: DrawnEdge[];
  selectedIdx: number | null;
};

export type DrawingSubMode = 'snap' | 'straight' | 'select' | 'cut';

export type DrawingMenuSelection = (
  { nodeId: string } | { edge: DrawingEdgePosition }
) & { x: number; y: number };
