import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { bindDrawingPointerEvents, drawingNodeAt, TOUCH_NODE_RADIUS } from '../src/features/editor/drawingPointer';

function fixture() {
  const input = new EventTarget();
  const surface = new EventTarget();
  const outside = new EventTarget();
  const calls: string[] = [];
  const unbind = bindDrawingPointerEvents(input as unknown as Window, surface as unknown as HTMLDivElement, {
    touchTap: () => calls.push('tap'),
    openMenu: event => { event.preventDefault(); calls.push('menu'); return true; },
    press: () => calls.push('press'), move: () => calls.push('move'), release: () => calls.push('release'),
    cancel: () => calls.push('cancel'), lost: () => calls.push('lost'), leave: () => calls.push('leave'), click: () => calls.push('click'),
  });
  function emit(type: string, button = 2, x = 10, target = surface, pointerType = "mouse", isPrimary = true) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      button, pointerType, isPrimary, pointerId: isPrimary ? 1 : 2, clientX: x, clientY: 10, composedPath: () => [target, input],
    });
    input.dispatchEvent(event);
    return event;
  }
  return { emit, calls, unbind, outside };
}

test('right button release restores a swallowed context menu and suppresses duplicate events', () => {
  const { emit, calls, unbind } = fixture();
  emit('pointerdown');
  emit('pointerup');
  assert.equal(emit('contextmenu').defaultPrevented, true);
  assert.deepEqual(calls, ['menu']);
  unbind();
  emit('contextmenu');
  assert.deepEqual(calls, ['menu']);
});

test('context menus work before pointer release and right drags and outside clicks do not open one', () => {
  const { emit, calls, outside } = fixture();
  emit('pointerdown');
  emit('contextmenu');
  emit('pointerup');
  emit('pointerdown');
  emit('pointerup', 2, 40);
  emit('pointerdown', 2, 10, outside);
  emit('pointerup', 2, 10, outside);
  assert.deepEqual(calls, ['menu']);
});

test('primary press and release use the map surface and still release outside it', () => {
  const { emit, calls, outside } = fixture();
  emit('pointerdown', 0);
  emit('pointermove', 0);
  emit('pointerup', 0, 10, outside);
  emit('click', 0, 10, outside);
  assert.deepEqual(calls, ['press', 'move', 'release']);
});

test('editor mounts the drawing menu and station move overlays', () => {
  const source = fs.readFileSync('src/App.tsx', 'utf8');
  assert.ok(source.includes('<DrawingContextMenu'));
  assert.ok(source.includes('{stationMoveOverlay}'));
});

test('projected station can be picked when the map event targets a canvas instead of the marker', () => {
  const nodes = [
    { id: 'station', lng: 50, lat: 60, name: '甲', isStop: true },
    { id: 'node', lng: 90, lat: 90, name: '', isStop: false },
  ];
  const project = (node: typeof nodes[number]) => ({ x: node.lng, y: node.lat });
  assert.equal(drawingNodeAt(nodes, null, { x: 58, y: 63 }, project)?.id, 'station');
  assert.equal(drawingNodeAt(nodes, '1', { x: 50, y: 60 }, project)?.id, 'node');
  assert.equal(drawingNodeAt(nodes, '', { x: 70, y: 65 }, project), undefined);
});

test('cancelled right-click and release outside the map cannot edit a drawing', () => {
  const { emit, calls, outside, unbind } = fixture();
  emit('pointerdown');
  emit('pointercancel');
  emit('pointerup');
  emit('pointerdown');
  emit('pointerup', 2, 10, outside);
  emit('contextmenu', 2, 10, outside);
  assert.deepEqual(calls, ['cancel']);
  emit('contextmenu');
  assert.deepEqual(calls, ['cancel', 'menu']);
  unbind();
});

test('a second right-click at the same location still opens the menu after a fallback', () => {
  const { emit, calls, unbind } = fixture();
  for (let i = 0; i < 2; i++) {
    emit('pointerdown');
    emit('pointerup');
    emit('contextmenu');
  }
  assert.deepEqual(calls, ['menu', 'menu']);
  unbind();
});

test('touch picks the nearest existing drawing node without merging same-name platforms', () => {
  const nodes = [0, 36].map(x => ({ id: String(x), lng: x, lat: 0, name: '青岛大学', isStop: true }));
  const at = (x: number, marker: string | null = null) => drawingNodeAt(nodes, marker, { x, y: 0 },
    node => ({ x: node.lng, y: node.lat }), TOUCH_NODE_RADIUS);
  assert.equal(at(-21), nodes[0]);
  assert.equal(at(19), nodes[1]);
  assert.equal(at(19, '0'), nodes[0]);
  assert.equal(at(59), undefined);
});

test('only a single finger tap triggers touch picking, not pan, pinch, cancel or pen', () => {
  const { emit, calls, unbind } = fixture();
  const touch = (type: string, x = 10, primary = true) => emit(type, 0, x, undefined, 'touch', primary);
  touch('pointerdown');
  touch('pointerup', 15);
  assert.equal(calls.filter(call => call === 'tap').length, 1);
  touch('pointerdown');
  touch('pointermove', 40);
  touch('pointerup');
  touch('pointerdown');
  touch('pointerdown', 20, false);
  touch('pointerup');
  touch('pointerdown');
  touch('pointercancel');
  touch('pointerup');
  emit('pointerdown', 0, 10, undefined, 'pen');
  emit('pointerup', 0, 10, undefined, 'pen');
  assert.equal(calls.filter(call => call === 'tap').length, 1);
  unbind();
});
