import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { useMapLifecycle } from '../src/features/map/useMapLifecycle';
import { encodeDeltaE6, encodeVarintDelta } from '../src/utils/geometryEncoding';
import { getLatLng } from '../src/utils/mapGeometry';
import { decodeMapCityBoundaries, findMapCity } from '../src/utils/mapCityBoundaries';
import type { Point } from '../src/utils/localTransit';

const asset = new URL('../public/city-boundaries-v1.json', import.meta.url);
const boundaries = decodeMapCityBoundaries(JSON.parse(readFileSync(asset, 'utf8')));

test('map center selects the actual city even where neighboring transit extents overlap', () => {
  const cases: [Point, string][] = [
    [[113.665, 34.751], '郑州市'],
    [[113.25, 35.22], '焦作市'],
    [[112.60, 35.07], '济源市'],
    [[114.61, 38.025], '石家庄市'],
    [[114.28, 34.80], '开封市'],
    [[114.02, 33.59], '漯河市'],
    [[116.40, 39.90], '北京市'],
    [[117.08, 39.96], '廊坊市'],
    [[113.26, 23.13], '广州市'],
    [[113.12, 23.02], '佛山市'],
    [[113.95, 22.55], '深圳市'],
    [[114.17, 22.30], '香港特别行政区'],
    [[109.84, 19.04], '琼中黎族苗族自治县'],
    [[116.13, 24.29], '梅州市'],
  ];
  for (const [point, city] of cases) assert.equal(findMapCity(boundaries, point)?.name, city);
  assert.equal(findMapCity(boundaries, [140, 38]), undefined);
});

test('local boundaries honor holes, detached areas and the smaller polygon in overlaps', () => {
  const square = (west: number, south: number, east: number, north: number) =>
    Buffer.from(encodeVarintDelta(encodeDeltaE6([
      [west, south], [east, south], [east, north], [west, north], [west, south],
    ]))).toString('base64');
  const fixture = decodeMapCityBoundaries([
    ['大市', [110, 30], [[square(110, 30, 116, 36), square(111, 31, 112, 32)], [square(118, 38, 119, 39)]]],
    ['小市', [113, 33], [[square(113, 33, 115, 35)]]],
  ]);
  assert.equal(findMapCity(fixture, [110.5, 30.5])?.name, '大市');
  assert.equal(findMapCity(fixture, [111.5, 31.5]), undefined);
  assert.equal(findMapCity(fixture, [118.5, 38.5])?.name, '大市');
  assert.equal(findMapCity(fixture, [116.5, 37.5]), undefined);
  for (const order of [fixture, fixture.toReversed()]) {
    assert.equal(findMapCity(order, [114, 34])?.name, '小市');
  }
});

test('map movement and zoom use only locally loaded boundaries, including outside China', async () => {
  // Execute the hook's real effect with a fake map and no browser or SDK network.
  // This also guards its event wiring, which a direct findMapCity test cannot check.
  const source = ts.createSourceFile('useMapLifecycle.ts',
    readFileSync(new URL('../src/features/map/useMapLifecycle.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'useMapLifecycle');
  assert.ok(declaration);
  const executable = ts.transpile(declaration.getText(source).replace(/^export /, ''), { target: ts.ScriptTarget.ES2022 });

  const listeners = new Map<string, () => void>();
  const cities: string[] = [];
  const zoomLevels: number[] = [];
  const outgoing: string[] = [];
  let center = { lng: 116.40, lat: 39.90 };
  let boundaryReads = 0;
  let destroyed = false;
  let dispose: (() => void) | undefined;
  class FakeMap {
    getCenter() { return center; }
    getZoom() { return 15; }
    on(event: string, callback: () => void) { listeners.set(event, callback); }
    off(event: string) { listeners.delete(event); }
    add() {}
    destroy() { destroyed = true; listeners.clear(); }
  }
  const unexpectedRequest = (source: string) => {
    outgoing.push(source);
    throw Error('unexpected provider request: ' + source);
  };
  const sdk = {
    Map: FakeMap, OverlayGroup: class {},
    Geocoder: class { getAddress() { unexpectedRequest('geocoder'); } },
    PlaceSearch: class { search() { unexpectedRequest('place search'); } },
  };
  const hook: typeof useMapLifecycle = runInNewContext(executable + '\nuseMapLifecycle;', {
    useEffect: (effect: () => () => void) => { dispose = effect(); },
    AMapLoader: { load: async () => sdk }, AMap: sdk,
    window: { setTimeout, clearTimeout, AMap: sdk },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: () => unexpectedRequest('fetch'),
    loadMapCityBoundaries: async () => { boundaryReads++; return boundaries; },
    findMapCity, getLatLng, AbortController, console,
  });
  const ref = <T>(current: T) => ({ current });
  hook({
    gamePage: false, containerRef: ref(null), mapRef: ref(null), initialZoom: 12,
    markerGroupRef: ref(null), lineGroupRef: ref(null), priorityCoverageRef: ref(null),
    satelliteLayerRef: ref(null), roadNetLayerRef: ref(null), syncVisibleStopsRef: ref(() => {}),
    defaultMapClickHandlerRef: ref(null), mapClickHandlerRef: ref(null), roadViewportCleanupRef: ref(null),
    timelineOverlaysRef: ref([]), setMapInstance() {}, setLoading() {},
    setCurrentCity: city => cities.push(city), setZoomLevel: zoom => zoomLevels.push(zoom),
    mapKeyForPage: async () => 'fixture', setApiErrorNotification: assert.fail, onMapClick() {},
  });
  try {
    await setImmediate();
    assert.deepEqual(cities, ['北京市']);
    const move = listeners.get('moveend'), zoom = listeners.get('zoomend');
    assert.ok(move && zoom);
    center = { lng: 117.08, lat: 39.96 };
    move();
    zoom();
    center = { lng: 140, lat: 38 };
    move();
    assert.deepEqual(cities, ['北京市', '廊坊市', '廊坊市', '全国']);
    assert.deepEqual(zoomLevels, [15]);
    assert.equal(boundaryReads, 1);
    assert.deepEqual(outgoing, []);
  } finally {
    dispose?.();
  }
  assert.equal(destroyed, true);
});
