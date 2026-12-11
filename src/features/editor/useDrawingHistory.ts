import { useState } from 'react';
import type { DrawingHistoryEntry } from './drawingState';

type HistoryOptions = {
  isBlocked: () => boolean;
  readCurrent: () => DrawingHistoryEntry;
  restore: (entry: DrawingHistoryEntry) => void;
};

export function useDrawingHistory({ isBlocked, readCurrent, restore }: HistoryOptions) {
  const [undoStack, setUndoStack] = useState<DrawingHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<DrawingHistoryEntry[]>([]);

  function handleUndo() {
    if (isBlocked() || !undoStack.length) return;
    const entry = undoStack[undoStack.length - 1];
    setUndoStack(stack => stack.slice(0, -1));
    const current = readCurrent();
    setRedoStack(stack => [...stack, current]);
    restore(entry);
  }

  function handleRedo() {
    if (isBlocked() || !redoStack.length) return;
    const entry = redoStack[redoStack.length - 1];
    setRedoStack(stack => stack.slice(0, -1));
    const current = readCurrent();
    setUndoStack(stack => [...stack, current]);
    restore(entry);
  }

  return { undoStack, redoStack, setUndoStack, setRedoStack, handleUndo, handleRedo };
}
