import assert from 'node:assert/strict';
import test from 'node:test';
import { completedStep, type PracticeSnapshot } from '../src/features/editor/practiceSteps';

const base: PracticeSnapshot = {
  points: 0, edges: 0, stops: 0, mode: 'straight', history: '',
  stationText: '', locations: '', list: false, info: false,
};

test('map practice follows edits, not clicks on tool buttons', () => {
  let prev = base;
  const changes: Partial<PracticeSnapshot>[] = [
    { points: 1, stops: 1 }, { points: 2, edges: 1 }, { stops: 2 },
    { mode: 'snap', points: 3, edges: 2 }, { mode: 'select', stationText: '南站' },
    { locations: 'moved' }, { mode: 'cut', edges: 1 }, { history: 'undo', edges: 2 },
    { history: 'redo', edges: 1 }, { history: 'undo', edges: 2 }, { stops: 3 },
    { list: true }, { info: true },
  ];
  changes.forEach((change, i) => {
    assert.equal(completedStep(i, prev, prev), false);
    const next = { ...prev, ...change };
    assert.ok(completedStep(i, prev, next), String(i));
    prev = next;
  });
});

test('a failed snap and deleting a point are not a successful route or move', () => {
  assert.equal(completedStep(3, base, { ...base, mode: 'snap' }), false);
  assert.equal(completedStep(3, base, { ...base, edges: 1 }), false);
  assert.equal(completedStep(5, { ...base, stops: 1 }, { ...base, locations: 'x', mode: 'select' }), false);
});
