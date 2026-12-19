import assert from 'node:assert/strict';
import test from 'node:test';
import { loadNodeCityBoundaries } from '../src/server/nodeCityBoundaries';
import { resolveLineEndpointCities, resolveRouteEndpointCities } from '../src/utils/crossCity';
import { mergeCrossCityMirror } from '../scripts/publish-route-edits';
import type { BusLine } from '../src/types';
import type { CityDataset } from '../src/utils/cityDataset';

const boundaries = loadNodeCityBoundaries();

test('detects a single city when both endpoints are in Guangzhou', () => {
  assert.ok(boundaries.length > 300);
  const cities = resolveRouteEndpointCities(
    {
      start: { lng: 113.2644, lat: 23.1291 },
      end: { lng: 113.3245, lat: 23.1064 },
    },
    boundaries,
  );
  assert.deepEqual(cities, ['广州市']);
});

test('detects both cities when endpoints span Guangzhou and Foshan', () => {
  const line: Pick<BusLine, 'via_stops' | 'path' | 'city'> = {
    city: '广州市',
    path: [[113.2644, 23.1291], [113.1214, 23.0215]],
    via_stops: [
      { name: '广州始发站', location: { lng: 113.2644, lat: 23.1291 } },
      { name: '佛山终点站', location: { lng: 113.1214, lat: 23.0215 } },
    ],
  };
  const cities = resolveLineEndpointCities(line, boundaries);
  assert.deepEqual(cities, ['广州市', '佛山市']);
});

test('mirrors new, modified, and deleted cross-city routes into the secondary city without duplicates', () => {
  const base: CityDataset = {
    schemaVersion: 1,
    city: '佛山市',
    scope: 'city',
    coverage: 'observed',
    retrievalComplete: false,
    filtered: false,
    capturedAt: '2026-12-16T00:00:00.000Z',
    lines: [],
    stops: [],
  };
  const line: BusLine = {
    id: 'cross-1',
    name: '广佛1路',
    city: '广州市',
    path: [[113.2644, 23.1291], [113.1214, 23.0215]],
    via_stops: [
      { name: '广州始发站', location: { lng: 113.2644, lat: 23.1291 } },
      { name: '佛山终点站', location: { lng: 113.1214, lat: 23.0215 } },
    ],
  };
  const approval = { id: 'ord-1', city: '广州市', mode: 'mixed', revision: 'r1', capturedAt: Date.parse('2026-12-16T10:00:00.000Z') };

  const added = mergeCrossCityMirror(base, '佛山市', approval, [{ kind: 'new', before: null, line: JSON.stringify(line) }]);
  assert.equal(added.changed, true);
  assert.equal(added.dataset.lines.length, 1);
  assert.equal(added.dataset.lines[0].city, '佛山市');

  const deduped = mergeCrossCityMirror(added.dataset, '佛山市', approval, [{ kind: 'new', before: null, line: JSON.stringify(line) }]);
  assert.equal(deduped.dataset.lines.length, 1);

  const removed = mergeCrossCityMirror(deduped.dataset, '佛山市', approval, [{ kind: 'deleted', before: null, line: JSON.stringify(line) }]);
  assert.equal(removed.changed, true);
  assert.equal(removed.dataset.lines.length, 0);
});

test('loop serves intermediate cities but does not claim cities crossed without stops', () => {
  const fs = { name: '佛山', location: { lng: 113.1214, lat: 23.0215 } };
  const gz = { name: '广州', location: { lng: 113.2644, lat: 23.1291 } };
  const line = { city: '佛山', path: [[113.2644, 23.1291]] as [number, number][], via_stops: [fs, gz, gz, fs] };
  assert.deepEqual(resolveLineEndpointCities(line, boundaries), ['佛山市', '广州市']);
  assert.deepEqual(resolveLineEndpointCities({ ...line, via_stops: [fs, fs] }, boundaries), ['佛山市']);
});
