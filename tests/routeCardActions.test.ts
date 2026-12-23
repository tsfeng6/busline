import assert from 'node:assert/strict';
import test from 'node:test';
import { createRouteCardActions, familyForLine } from '../src/features/map/routeCardActions';
import type { BusLine } from '../src/types';

const initial: BusLine = {
  id: 'outbound', name: '8路(A--B)', path: [], stops: [],
};

function setup() {
  const calls: string[] = [];
  const actions = createRouteCardActions({
    closeActiveLine: () => calls.push('close route and remove its highlight'),
    closeStopOrSegment: () => calls.push('close underlying selection'),
  });
  return { actions, calls };
}

test('closing the route family dismisses both cards without restoring a prior direction', () => {
  const { actions, calls } = setup();
  actions.closeRouteCards();
  assert.deepEqual(calls, ['close route and remove its highlight', 'close underlying selection']);
});

test('back dismisses the unified card and keeps the stop or road selection', () => {
  const { actions, calls } = setup();
  actions.backFromRouteFamily();
  assert.deepEqual(calls, ['close route and remove its highlight']);
});

test('opening a direction preselects it even before the other directions load', () => {
  const line = { ...initial, city: '北京市', stime: '0520', etime: '2200' };
  const family = familyForLine(line, '全国');
  assert.equal(family.name, '8路');
  assert.equal(family.city, '北京市');
  assert.equal(family.initial, line);
  const [direction] = family.local;
  assert.deepEqual([direction.id, direction.startStop, direction.endStop, direction.stime, direction.etime],
    ['outbound', 'A', 'B', '0520', '2200']);
});

test('a local direction retains explicit stops and fixed departures', () => {
  const family = familyForLine({ ...initial, name: '8路', start_stop: 'B', end_stop: 'A', departures: ['06:30'] }, '北京');
  const [direction] = family.local;
  assert.deepEqual([direction.city, direction.startStop, direction.endStop, direction.fixedSchedule], ['北京', 'B', 'A', true]);
});
