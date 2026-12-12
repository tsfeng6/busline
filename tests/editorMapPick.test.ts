import assert from 'node:assert/strict';
import test from 'node:test';
import { pickEditorFeature, pickStation } from '../src/features/editor/EditorMapPick';
import type { ViewportTransitSelection, ViewportStop } from '../src/components/ViewportTransitLayer';

const project = ([x, y]: [number, number]) => ({ x, y });
const stop: ViewportStop = {
  city: '天津', name: '和平路', location: { lng: 117, lat: 39 }, id: 'a', key: 'a',
  x: 0, y: 0, lines: [], address: '', terminal: false, isBusStop: true,
};
const layer: ViewportTransitSelection = {
  stops: () => [stop], platforms: () => [],
  routesAt: () => ['10路(甲--乙)', '2路(甲--乙)', '2路(乙--甲)'].map((name, i) => ({ name, city: '天津', id: String(i) })),
};

test('editor chooses the station over a line and keeps its actual location', () => {
  assert.deepEqual(pickEditorFeature(layer, [120, 42], project)?.station,
    { name: stop.name, city: stop.city, location: [117, 39] });
});

test('editor road cards preserve both direction IDs, empty clicks dismiss', () => {
  assert.deepEqual(pickEditorFeature(layer, [70, 42], project)?.routes.map(r => r.id), ['1', '2', '0']);
  assert.equal(pickEditorFeature({ ...layer, routesAt: () => [] }, [70, 42], project), undefined);
});

test('right click shows only the nearest platform services and excludes passing routes', () => {
  const nearby = { ...layer, stops: () => [
    { ...stop, lines: ['10路', '2路'] }, { ...stop, lines: ['2路'] },
    { ...stop, location: { lng: 123, lat: 39 }, lines: ['5路'] },
  ] };
  assert.deepEqual(pickStation(nearby, { x: 118, y: 39 }, project, true)?.serving, ['2路', '10路']);
  assert.equal(pickStation(nearby, { x: 60, y: 39 }, project, true), undefined);
  assert.equal(pickEditorFeature(nearby, [118, 39], project)?.serving, undefined);
});
