import { useCallback, useEffect, useRef, useState } from 'react';
import type { DrawingMenuSelection } from './drawingState';

export function useDrawingContextMenu() {
  const [drawingMenu, setDrawingMenu] = useState<DrawingMenuSelection>();
  const drawingMenuRef = useRef<HTMLDivElement>(null);
  const closeDrawingMenu = useCallback(() => setDrawingMenu(undefined), []);

  useEffect(() => {
    if (!drawingMenu) return;
    const dismiss = (event: PointerEvent) => {
      if (!drawingMenuRef.current?.contains(event.target as Node)) closeDrawingMenu();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeDrawingMenu();
    };
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('keydown', escape);
    };
  }, [drawingMenu, closeDrawingMenu]);

  return { drawingMenu, setDrawingMenu, drawingMenuRef, closeDrawingMenu };
}
