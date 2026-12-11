import type { BusLine } from '../../types';

interface RouteCardOptions {
  initialDirection?: BusLine;
  activeDirection: Pick<BusLine, 'id' | 'name'> | null;
  clearFamily: () => void;
  closeActiveLine: () => void;
  closeStopOrSegment: () => void;
  previewRouteDirection: (line: BusLine) => void;
}

export function createRouteCardActions({
  initialDirection, activeDirection, clearFamily, closeActiveLine, closeStopOrSegment, previewRouteDirection,
}: RouteCardOptions) {
  return {
    closeRouteCards() {
      closeActiveLine();
      closeStopOrSegment();
    },
    backFromRouteFamily() {
      if (!initialDirection) {
        closeActiveLine();
        return;
      }
      clearFamily();
      if (initialDirection.id !== activeDirection?.id || initialDirection.name !== activeDirection?.name) {
        previewRouteDirection(initialDirection);
      }
    },
  };
}
