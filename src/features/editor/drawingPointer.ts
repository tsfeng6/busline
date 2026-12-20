import type { DrawingPixel, DrawnNode } from '../../utils/routeDrawingGraph';

export function drawingNodeAt(
  nodes: DrawnNode[], markerIndex: string | null, pixel: DrawingPixel,
  project: (node: DrawnNode) => DrawingPixel, tolerance = 12,
) {
  if (markerIndex !== null && /^\d+$/.test(markerIndex) && nodes[Number(markerIndex)]) {
    return nodes[Number(markerIndex)];
  }
  let nearest: DrawnNode | undefined;
  for (const node of nodes) {
    const point = project(node);
    const distance = Math.hypot(point.x - pixel.x, point.y - pixel.y);
    if (distance < tolerance) {
      nearest = node;
      tolerance = distance;
    }
  }
  return nearest;
}

export const TOUCH_NODE_RADIUS = 22;

type PointerActions = {
  touchTap?: (event: PointerEvent, surface: HTMLDivElement) => void;
  openMenu: (event: MouseEvent, surface: HTMLDivElement) => boolean;
  press: (event: PointerEvent, surface: HTMLDivElement) => void;
  move: (event: PointerEvent) => void;
  release: (event: PointerEvent) => void;
  cancel: () => void;
  lost: (event: PointerEvent) => void;
  leave: () => void;
  click: (event: MouseEvent) => void;
};

export function bindDrawingPointerEvents(
  input: Window, surface: HTMLDivElement, actions: PointerActions,
) {
  const onMap = (event: Event) => event.composedPath().includes(surface);
  let tap: PointerEvent | undefined;
  const withinTap = (start: PointerEvent, end: PointerEvent) =>
    Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) <= 8;
  let secondary: { id: number; x: number; y: number; handled: boolean } | undefined;
  let fallback: { x: number; y: number; time: number } | undefined;
  const press = (event: PointerEvent) => {
    tap = event.pointerType === 'touch' && event.isPrimary && event.button === 0 && onMap(event)
      ? event : undefined;
    if (!onMap(event)) return;
    fallback = undefined;
    if (event.button === 2) {
      secondary = { id: event.pointerId, x: event.clientX, y: event.clientY, handled: false };
    } else actions.press(event, surface);
  };
  const context = (event: MouseEvent) => {
    tap = undefined;
    if (!onMap(event)) return;
    if (fallback && event.timeStamp - fallback.time < 500
      && Math.hypot(event.clientX - fallback.x, event.clientY - fallback.y) <= 8) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const handled = actions.openMenu(event, surface);
    if (secondary) secondary.handled ||= handled;
  };
  const move = (event: PointerEvent) => {
    if (tap?.pointerId === event.pointerId && !withinTap(tap, event)) tap = undefined;
    if (onMap(event)) actions.move(event);
  };
  const release = (event: PointerEvent) => {
    if (event.button !== 2) {
      const start = tap;
      tap = undefined;
      actions.release(event);
      if (start?.pointerId === event.pointerId && !event.defaultPrevented && onMap(event)
        && event.timeStamp - start.timeStamp < 500 && withinTap(start, event)) {
        actions.touchTap?.(start, surface);
      }
      return;
    }
    const gesture = secondary;
    secondary = undefined;
    if (gesture?.id !== event.pointerId || gesture.handled || !onMap(event)
      || Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) return;
    if (actions.openMenu(event, surface)) fallback = { x: event.clientX, y: event.clientY, time: event.timeStamp };
  };
  const cancel = (event: PointerEvent) => {
    tap = undefined;
    if (secondary?.id === event.pointerId) secondary = undefined;
    if (onMap(event)) actions.cancel();
  };
  const click = (event: MouseEvent) => {
    if (onMap(event)) actions.click(event);
  };
  input.addEventListener('pointerdown', press, true);
  input.addEventListener('pointermove', move, true);
  input.addEventListener('pointerup', release, true);
  input.addEventListener('pointercancel', cancel, true);
  input.addEventListener('contextmenu', context, true);
  input.addEventListener('click', click, true);
  surface.addEventListener('lostpointercapture', actions.lost, true);
  surface.addEventListener('pointerleave', actions.leave);
  return () => {
    input.removeEventListener('pointerdown', press, true);
    input.removeEventListener('pointermove', move, true);
    input.removeEventListener('pointerup', release, true);
    input.removeEventListener('pointercancel', cancel, true);
    input.removeEventListener('contextmenu', context, true);
    input.removeEventListener('click', click, true);
    surface.removeEventListener('lostpointercapture', actions.lost, true);
    surface.removeEventListener('pointerleave', actions.leave);
  };
}
