import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OperatingHours } from '../src/components/OperatingHours';
import type { BusLine } from '../src/types';
import { normalizeCityDataset, type CityDataset } from '../src/utils/cityDataset';
import { normalizeServiceCalendar, type ServiceCalendar } from '../src/utils/routeServiceCalendar';
import { isLineOperating } from '../src/utils/timeline';

test('dated frequency plans preserve each day selector and overnight operating hours', () => {
  const calendar = normalizeServiceCalendar({
    mode: 'frequency',
    plans: [
      { day: { kind: 'weekday', day: 7 }, first: ' 6:05 ', last: '8:10', departures: [] },
      { day: { kind: 'range', from: 5, through: 1 }, first: '22:00', last: '1:15' },
      { day: { kind: 'workday' }, first: '06:30', last: '21:00' },
      { day: { kind: 'nonWorkday' }, first: '07:30', last: '20:00' },
      { day: { kind: 'holiday' }, first: '08:00', last: '19:00' },
    ],
  });
  assert.deepEqual(calendar, {
    mode: 'frequency',
    plans: [
      { day: { kind: 'weekday', day: 7 }, first: '06:05', last: '08:10' },
      { day: { kind: 'range', from: 5, through: 1 }, first: '22:00', last: '01:15' },
      { day: { kind: 'workday' }, first: '06:30', last: '21:00' },
      { day: { kind: 'nonWorkday' }, first: '07:30', last: '20:00' },
      { day: { kind: 'holiday' }, first: '08:00', last: '19:00' },
    ],
  });
  const expanded = renderToStaticMarkup(createElement(OperatingHours, { serviceCalendar: calendar }));
  assert.match(expanded, /星期五至星期一.*首班 22:00 · 末班 01:15/);
  assert.match(expanded, /法定节假日.*首班 08:00 · 末班 19:00/);
  assert.doesNotMatch(expanded, /定班车/);
});

test('a dated fixed schedule sorts and deduplicates each plan without combining dates', () => {
  const calendar = normalizeServiceCalendar({
    mode: 'fixed',
    plans: [
      { day: { kind: 'weekday', day: 2 }, departures: ['22:30', '6:20', '06:20'], first: '09:40' },
      { day: { kind: 'holiday' }, departures: ['6:20', '09:00'] },
    ],
  });
  assert.deepEqual(calendar, {
    mode: 'fixed',
    plans: [
      { day: { kind: 'weekday', day: 2 }, departures: ['06:20', '22:30'] },
      { day: { kind: 'holiday' }, departures: ['06:20', '09:00'] },
    ],
  });
  const expanded = renderToStaticMarkup(createElement(OperatingHours, { serviceCalendar: calendar }));
  assert.match(expanded, /定班车 · 分日期运营/);
  assert.match(expanded, /星期二.*06:20、22:30/);
  assert.match(expanded, /法定节假日.*06:20、09:00/);
  assert.doesNotMatch(expanded, /首班|末班|09:40/);

  const compact = renderToStaticMarkup(createElement(OperatingHours, {
    datedSchedule: true, fixedSchedule: true, compact: true, first: '08:45', last: '17:30',
  }));
  assert.match(compact, />分日期运营</);
  assert.doesNotMatch(compact, /定班车|首班|末班|08:45|17:30|<ul/);
});

test('one invalid or incomplete plan rejects the entire dated calendar', () => {
  const working = { day: { kind: 'workday' }, departures: ['06:00'] };
  for (const invalid of [
    { day: { kind: 'weekday', day: 0 }, departures: ['08:00'] },
    { day: { kind: 'range', from: 1, through: 8 }, departures: ['08:00'] },
    { day: { kind: 'weekend' }, departures: ['08:00'] },
    { day: { kind: 'holiday' }, departures: ['08:00', '24:00'] },
    { day: { kind: 'holiday' }, departures: [] },
  ]) {
    assert.equal(normalizeServiceCalendar({ mode: 'fixed', plans: [working, invalid] }), undefined, JSON.stringify(invalid));
  }
  assert.equal(normalizeServiceCalendar({
    mode: 'frequency', plans: [{ day: { kind: 'workday' }, first: '06:00', last: '' }],
  }), undefined);
  assert.equal(normalizeServiceCalendar({ mode: 'fixed', plans: [] }), undefined);
});

test('snapshot validation replaces stale daily fields with the dated calendar used by the route card', () => {
  const calendar: ServiceCalendar = { mode: 'fixed', plans: [{ day: { kind: 'holiday' }, departures: ['08:00'] }] };
  const line: BusLine = {
    id: 'dated', name: '10路', stops: [], path: [[116, 39.9], [116.1, 39.9]], serviceCalendar: calendar,
    stime: '07:00', etime: '20:00', departures: ['05:00'], scheduleDescription: '旧时刻表',
  };
  const city: CityDataset = {
    schemaVersion: 1, city: '北京市', scope: 'city', coverage: 'observed', capturedAt: '2026-01-01T00:00:00Z',
    retrievalComplete: true, filtered: false, lines: [line],
    stops: [{ id: 'start', name: '始发站', address: '', location: { lng: 116, lat: 39.9 } }],
  };
  const [saved] = normalizeCityDataset(city).lines;
  assert.deepEqual(saved.serviceCalendar, calendar);
  for (const key of ['stime', 'etime', 'departures', 'scheduleDescription']) assert.equal(Object.hasOwn(saved, key), false, key);
  assert.equal(isLineOperating(saved, 480), null, 'the daily timeline cannot infer holidays from a clock time');
  assert.throws(() => normalizeCityDataset({ ...city, lines: [{ ...line, serviceCalendar: { mode: 'fixed', plans: [] } }] }),
    /请完整填写分日期运营计划/);
});
