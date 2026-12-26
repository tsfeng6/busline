import test from 'node:test';
import assert from 'node:assert/strict';
import { drawingCsv, parseDrawingCsv } from '../src/utils/drawingCsv';
import { drawingDrafts, updateDrawingDraft } from '../src/utils/drawingImport';
import { readCityImportGeometry } from '../src/utils/cityFileImport';
import type { EditorDraft } from '../src/utils/routeEditClient';
import { newDrawing, redrawRoad } from '../src/features/editor/redrawRoad';

const source: EditorDraft = {
  city: '北京', localId: 'work-1', target: 'private-target', reason: 'private-reason',
  line: { id: 'published', name: '28路', stime: '0600', etime: '22:30',
    path: [[116,40],[116.003,40.002],[116.006,40]],
    via_stops: [{name: '甲,"南"',location:{lng:116,lat:40},stopType:'timed',timedNote:'仅早班'},
      {name:'=乙',location:{lng:116.006,lat:40}}] },
};

test('editable CSV works in both importers and retains separate geometry and stop data',async () => {
  const text = drawingCsv(source);
  assert.ok(text.startsWith('\uFEFF'));
  assert.ok(text.includes("'=乙"));
  assert.doesNotMatch(text,/private-|published/);
  const parsed = parseDrawingCsv(text);
  assert.equal(parsed.csvId,source.localId);
  const [draft] = drawingDrafts(parsed,[]);
  assert.deepEqual(draft.line.path,source.line.path);
  assert.equal(draft.line.via_stops![0].name,'甲,"南"');
  assert.equal(draft.line.via_stops![1].name,'=乙');
  assert.equal(draft.workspace?.graph?.nodes[0].timedNote,'仅早班');
  assert.equal(draft.line.stime,'06:00');
  const batch = await readCityImportGeometry(new Blob([text]),'csv','gcj02');
  assert.equal(batch.lines.length,1);
});

test('collected drafts require completed redraw and export only the resulting geometry', async () => {
  const raw = {...source,fromCollected:true};
  assert.throws(()=>drawingCsv(raw),/自动绘制/);
  const original = raw.line;
  const line = await redrawRoad({...newDrawing(original,'drawn'),path:original.path},
    async (a,b)=>[a,{lng:116.004,lat:40.001},b],new AbortController().signal,()=>{},new Map(),{maxSegments:1});
  const prepared = {...raw,line,workspace:{collectedOriginal:original,changed:true,incomplete:false}};
  assert.throws(()=>drawingCsv({...prepared,line:original}),/自动绘制/);
  const csv = drawingCsv(prepared);
  assert.ok(!csv.includes('116.003'));
  const [edited] = drawingDrafts(parseDrawingCsv(csv.replace('06:00','6:15').replace('116.004','116.005')),[]);
  const updated = updateDrawingDraft(prepared,edited);
  assert.equal(updated.line.stime,'06:15');
  assert.equal(updated.target,raw.target);
  assert.equal(updated.workspace?.collectedOriginal,original);
  assert.equal(updated.workspace?.manuallyEdited,true);
  assert.ok(updated.line.path.some(p=>p[0]===116.005));
});

test('reject broken links, out of range coordinates, duplicate sequence and wrong CRS',()=>{
  const csv = drawingCsv(source);
  for (const bad of [csv.replace('GCJ-02','WGS84'),csv.replace('116.003','185'),
    csv.replace('track,work-1,2','track,work-1,1'),csv.replace('stop,work-1','stop,other')])
    assert.throws(()=>parseDrawingCsv(bad));
  assert.throws(()=>drawingCsv({...source,workspace:{incomplete:true,changed:true}}));
});

test('loops keep their final arrival and updating a timetable preserves the original stop IDs', () => {
  const first = {...source.line.via_stops![0], id:'stop-1'};
  const loop = {...source, line:{...source.line, path:[...source.line.path,source.line.path[0]],
    via_stops:[first,source.line.via_stops![1],first]}};
  const parsed = parseDrawingCsv(drawingCsv(loop).replace('22:30','23:00'));
  const [row] = drawingDrafts(parsed,[]);
  assert.equal(row.workspace?.graph?.nodes.filter(n=>n.isStop).length,3);
  const updated = updateDrawingDraft(loop,row);
  assert.equal(updated.line.etime,'23:00');
  assert.equal(updated.line.via_stops?.at(-1).id,'stop-1');
});

test('advanced schedules survive a CSV geometry update in the same workspace', () => {
  const fixed = {...source,line:{...source.line,stime:undefined,etime:undefined,departures:['09:00','15:00']}};
  const [row] = drawingDrafts(parseDrawingCsv(drawingCsv(fixed).replace('116.003','116.005')),[]);
  assert.deepEqual(updateDrawingDraft(fixed,row).line.departures,fixed.line.departures);
});
