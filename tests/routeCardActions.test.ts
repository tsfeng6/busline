import assert from 'node:assert/strict';
import test from 'node:test';
import { createRouteCardActions } from '../src/features/map/routeCardActions';
import type { BusLine } from '../src/types';

const initial: BusLine = {
  id: 'outbound', name: '8路(A--B)', path: [], stops: [],
};

function setup(initialDirection?: BusLine, activeDirection: BusLine | null = null) {
  const calls: string[] = [];
  const actions = createRouteCardActions({
    initialDirection, activeDirection,
    clearFamily: () => calls.push('clear family'),
    closeActiveLine: () => calls.push('close route and remove its highlight'),
    closeStopOrSegment: () => calls.push('close underlying selection'),
    previewRouteDirection: line => calls.push(line.id),
  });
  return { actions, calls };
}

test('closing the route family dismisses both cards without restoring a prior direction', () => {
  const { actions, calls } = setup(initial);
  actions.closeRouteCards();
  assert.deepEqual(calls, ['close route and remove its highlight', 'close underlying selection']);
});

test('going back keeps the underlying selection or restores the original direction', () => {
  const noPrevious = setup();
  noPrevious.actions.backFromRouteFamily();
  assert.deepEqual(noPrevious.calls, ['close route and remove its highlight']);

  const switched = setup(initial, { ...initial, id: 'inbound' });
  switched.actions.backFromRouteFamily();
  assert.deepEqual(switched.calls, ['clear family', 'outbound']);

  const sameDirection = setup(initial, initial);
  sameDirection.actions.backFromRouteFamily();
  assert.deepEqual(sameDirection.calls, ['clear family']);
});
