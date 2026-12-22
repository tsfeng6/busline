import test from 'node:test';
import assert from 'node:assert/strict';
import { routeSearchSummary } from '../src/utils/buslineSearch';

test('search formats compact and colon clocks consistently and keeps directions without hours', () => {
  const tip = { type: 'busline' as const, name: '246路', startStop: '太和(丰泰横路)总站', endStop: '广州火车东站总站' };
  for (const stime of ['0600', '06:00']) {
    assert.equal(routeSearchSummary({ ...tip, stime, etime: '2130' }), '太和(丰泰横路)总站 → 广州火车东站总站 · 06:00–21:30');
  }
  const out = { type: 'busline' as const, name: '833路', startStop: '太和总站', endStop: '广卫路总站' };
  assert.equal(routeSearchSummary(out), '太和总站 → 广卫路总站');
  assert.equal(routeSearchSummary({ ...out, startStop: out.endStop, endStop: out.startStop }), '广卫路总站 → 太和总站');
  assert.equal(routeSearchSummary({ ...out, stime: '0600', etime: '9999' }), '太和总站 → 广卫路总站');
});

test('local search can derive endpoints from the stop sequence', () => {
  const line = { id: 'a', name: '夜1路', path: [], via_stops: [{ name: '甲' }, { name: '乙' }], stime: '2300', etime: '0030' };
  assert.equal(routeSearchSummary({ type: 'busline', name: line.name, line }), '甲 → 乙 · 23:00–00:30');
  assert.equal(routeSearchSummary({ type: 'busline', name: '1路' }), '');
});
