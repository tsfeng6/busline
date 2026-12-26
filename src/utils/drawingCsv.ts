import { checkDrawingSource, prepareDrawingCopy } from './drawingImport';
import Papa from 'papaparse';
import { normalizeStopType, normalizeTimedNote } from './cityDatasetV2';
import { fullContestRouteName } from './contestRouteName';
import { formatOperatingTime } from './operatingHours';
import { graphFromBusLine } from './routeDrawingGraph';
import type { EditorDraft } from './routeEditClient';

type Row = Record<string, string>;
const unsafe = /^[=+@\-\t\r\n＝＋－＠]/;
const literal = (value = '') => unsafe.test(value.trimStart()) || value.startsWith("'") ? "'" + value : value;
const decode = (value = '') => value.startsWith("'") && (unsafe.test(value.slice(1)) || value.startsWith("''")) ? value.slice(1) : value;

// Use the batch importer’s route/stop/track schema. Never serialize the draft itself.
export function drawingCsv(draft: EditorDraft) {
  checkDrawingSource(draft);
  const { line, city, localId } = draft;
  const via = line.via_stops ?? [];
  if (draft.workspace?.incomplete || via.length < 2 || line.path.length < 2 || !line.name.trim() || !city || city === '全国')
    throw Error('请先补全线路信息、站点和走向。');
  if (via.length > 500 || line.path.length > 50000) throw Error('绘制文件最多支持 500 站和 5 万个轨迹点。');
  const advanced = line.serviceCalendar || line.departures?.length;
  const rows = [
    ['type','route_id','sequence','name','lng','lat','first_time','last_time','city','stop_type','timed_note','crs'],
    ['route',localId,'',literal(fullContestRouteName(line.name) || line.name),'','',advanced ? '' : clock(line.stime) || '',advanced ? '' : clock(line.etime) || '',literal(city),'','','GCJ-02'],
    ...via.map((s,i) => ['stop',localId,i+1,literal(s.name),s.location.lng,s.location.lat,'','','',s.stopType || '',literal(s.timedNote),'']),
    ...line.path.map(([lng,lat],i) => ['track',localId,i+1,'',lng,lat,'','','','','','']),
  ];
  return '\uFEFF' + Papa.unparse(rows);
}

export async function downloadDrawingCsv(draft: EditorDraft) {
  // Status reports and older drafts can enter the workspace without the usual opening redraw.
  if (!draft.action && !draft.workspace?.reversePending) draft = await prepareDrawingCopy(draft);
  const blob = new Blob([drawingCsv(draft)], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  const { name, via_stops: stops } = draft.line;
  link.download = [draft.city, fullContestRouteName(name), stops?.[0]?.name, stops?.at(-1)?.name]
    .join('-').replace(/[\\/:*?"<>|]/g, '_').slice(0,90) + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function coordinates(row: Row): [number, number] {
  const x = Number(row.lng), y = Number(row.lat);
  if (!row.lng || !row.lat || !Number.isFinite(x+y) || Math.abs(x)>180 || Math.abs(y)>90)
    throw Error('请检查 CSV 中的经纬度。');
  return [x,y];
}

function clock(value?: string) {
  if (!value) return undefined;
  const result = formatOperatingTime(/^\d{3}$/.test(value) ? '0'+value : value);
  if (!result) throw Error('请使用 06:00 格式填写首末班时间。');
  return result;
}

export function parseDrawingCsv(raw: string) {
  const parsed = Papa.parse<Row>(raw, { header: true, delimiter: ',', skipEmptyLines: 'greedy',
    transformHeader: s => s.trim(), transform: s => s.trim() });
  const rows = parsed.data;
  if (parsed.errors.length || !['type','route_id','sequence','name','lng','lat'].every(k => parsed.meta.fields?.includes(k)))
    throw Error('请按导出的 CSV 模板填写，保留表头。');
  const routes = rows.filter(r => r.type === 'route');
  if (routes.length !== 1) throw Error('请每个 CSV 保留一个方向，多线路文件请使用批量导入。');
  const route = routes[0];
  if (!route.route_id || rows.some(r => r.route_id !== route.route_id || !['route','stop','track'].includes(r.type)))
    throw Error('请检查记录类型和方向 ID。');
  if (rows.some(r => r.crs && r.crs.toLowerCase().replace('-', '') !== 'gcj02')) throw Error('请选择 GCJ-02 坐标。');
  function ordered(type: string, max: number) {
    const list = rows.filter(r => r.type === type);
    if (list.length < 2 || list.length > max) throw Error('需要 2 至 500 站和 2 至 50000 个轨迹点。');
    if (list.some(r => !/^\d+$/.test(r.sequence) || !Number.isSafeInteger(+r.sequence))
      || new Set(list.map(r => +r.sequence)).size !== list.length) throw Error('站序或轨迹序号无效或重复。');
    return list.sort((a,b) => +a.sequence - +b.sequence);
  }
  const via = ordered('stop',500).map(r => {
    const [lng,lat] = coordinates(r);
    const name = decode(r.name);
    const stopType = normalizeStopType(r.stop_type);
    if (name.length > 100 || (r.stop_type && !stopType)) throw Error('请检查站名长度和站点类型。');
    return { name, location: {lng,lat}, stopType, timedNote: normalizeTimedNote(decode(r.timed_note)) };
  });
  const path = ordered('track',50000).map(coordinates);
  if (!path.some(([x,y]) => x !== path[0][0] || y !== path[0][1])) throw Error('轨迹点不能全部重合。');
  const name = decode(route.name);
  const graph = graphFromBusLine({ id: '', name, path, via_stops: via });
  return { city: decode(route.city), name, csvId: route.route_id, directions: [{
    label: '方向', via, path, graph, unnamed: via.filter(s => !s.name).length,
    stime: clock(route.first_time), etime: clock(route.last_time), hours: '',
  }] };
}
