import { cityDataKey } from './cityDataset';
import type { DrawingGraph } from './routeDrawingGraph';
import type { EditorDraft } from './routeEditClient';

const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
function coordinate(v: unknown, max: number) {
  const n = typeof v === 'number' ? v : /^-?\d+(\.\d+)?$/.test(text(v)) ? Number(v) : NaN;
  if (!Number.isFinite(n) || Math.abs(n) > max) throw Error('文件中有无效坐标。');
  return n;
}

export function parseDrawingFile(raw: string) {
  let file;
  try { file = JSON.parse(raw.replace(/^\uFEFF/, '')); }
  catch { throw Error('无法读取文件，请选择完整的 .bll 文件。'); }
  if (file?.crs != null && text(file.crs).toLowerCase().replace('-', '') !== 'gcj02')
    throw Error('请选择 GCJ-02 坐标的绘制文件。');
  if (file?.fileVersion === 2 && file.format === 'busline-line') {
    if (!Array.isArray(file.primary?.route) || (file.secondary != null && !Array.isArray(file.secondary.route)))
      throw Error('文件缺少线路轨迹。');
    file = {
      lineName: file.name, cityName: file.cityName,
      route: { up: file.primary.route, down: file.secondary?.route },
      serviceTime: { up: file.primary.serviceTime, down: file.secondary?.serviceTime },
    };
  }
  if (!file?.route || (file.fileVersion != null && file.fileVersion !== 1)) throw Error('不支持的绘制文件格式。');
  const directions = [];
  for (const key of ['up','down'] as const) {
    const data = file.route[key];
    if (data == null) continue;
    if (!Array.isArray(data) || data.length > 50000) throw Error('线路轨迹无效或超过 5 万点。');
    if (!data.length) continue;
    const label = key === 'up' ? '上行' : '下行';
    const graph: DrawingGraph = { nodes: [], edges: [], startNodeId: null };
    const path: [number, number][] = [];
    const via = [];
    let previous = 0;
    // Use the file's station indices so repeated coordinates on loops stay distinct.
    for (const p of data) {
      if (p?.type !== 'station' && p?.type !== 'waypoint') throw Error(label + '含有未知节点。');
      const lng = coordinate(p.lng, 180), lat = coordinate(p.lat, 90);
      const i = path.push([lng, lat]) - 1;
      const isStop = p.type === 'station';
      if (!isStop && i && i !== data.length - 1) continue;
      const name = isStop ? text(p.name) : '';
      if (name.length > 100) throw Error(label + '站名过长。');
      if (isStop) via.push({ name, location: { lng, lat } });
      const id = key + '-' + i;
      const prev = graph.nodes.at(-1);
      graph.nodes.push({ id, name, lng, lat, isStop });
      if (prev) graph.edges.push({ id: 'edge-' + id, fromId: prev.id, toId: id,
        path: path.slice(previous).map(([lng,lat]) => ({ lng,lat })) });
      previous = i;
      graph.startNodeId = id;
    }
    if (via.length < 2 || via.length > 500 || !path.some(([x,y]) => x !== path[0][0] || y !== path[0][1]))
      throw Error(label + '需要有效轨迹及 2 至 500 个站点。');
    const hours = text(file.serviceTime?.[key]);
    const times = /^([01]?\d|2[0-3]):([0-5]\d)\s*[~～—-]\s*([01]?\d|2[0-3]):([0-5]\d)$/.exec(hours);
    const stime = times ? times[1].padStart(2,'0') + ':' + times[2] : undefined;
    const etime = times ? times[3].padStart(2,'0') + ':' + times[4] : undefined;
    directions.push({ label, unnamed: via.filter(s => !s.name).length, graph, path, via, stime, etime, hours });
  }
  if (!directions.length) throw Error('文件中没有线路。');
  return { city: text(file.cityName), name: text(file.lineName), directions };
}

export function drawingDrafts(file: ReturnType<typeof parseDrawingFile>, existing: EditorDraft[]): EditorDraft[] {
  const city = file.city.trim(), base = file.name.trim();
  const key = cityDataKey(city);
  if (!base) throw Error('请填写线路名。');
  const names = new Set(existing.filter(d => d.city.trim().replace(/市$/, '') === key).map(d => d.line.name));
  return file.directions.map(({ graph, path, via, stime, etime, label }) => {
    const start_stop = via[0].name, end_stop = via.at(-1)!.name;
    const ring = start_stop === end_stop && file.directions.length > 1;
    const pendingEndpoints = !start_stop || !end_stop;
    const name = pendingEndpoints ? base + '（' + label + '）' : base + (ring ? '（' + label + '）' : '') + '(' + start_stop + '--' + end_stop + ')';
    if (name.length > 200) throw Error('线路名过长。');
    if (names.has(name)) throw Error(name + ' 已在工作区，请取消勾选或修改线路名。');
    names.add(name);
    const localId = crypto.randomUUID();
    return { localId, city, reason: '', line: { id: localId, city, name, path, stops: [], via_stops: via,
      start_stop, end_stop, stime, etime }, workspace: { graph, changed: true, incomplete: via.some(s => !s.name),
        importedName: pendingEndpoints ? { base, temporary: name } : undefined } };
  });
}
