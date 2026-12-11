import { parseExpressionAt, tokenizer, tokTypes, type Options, type Token } from 'acorn';
import { unzipSync } from 'fflate';
import Papa from 'papaparse';
import readXlsxFile from 'read-excel-file/universal';
import { gpsToMap, type Point } from './localTransit';
import { getOperatingHours } from './operatingHours';

import { makeCityImportDataset, type CityImportGeometry, type CityImportFormat, type ImportCrs } from './cityImportFormats';

type Row = Record<string, string>;
type Route = { id: string; name: string; path: Point[]; stops: { id?: string; name: string; point: Point }[]; first?: string; last?: string; scheduleDescription?: string };
const maxBytes = 64 * 1024 * 1024;
const maxBundleBytes = 512 * 1024 * 1024;
const value = (data: unknown) => String(data ?? '').trim();
const point = (x: unknown, y: unknown): Point => {
  if ((typeof x !== 'number' && typeof x !== 'string') || (typeof y !== 'number' && typeof y !== 'string')
    || !value(x) || !value(y)) throw Error('存在缺少经纬度的记录。');
  const lng = Number(x), lat = Number(y);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) throw Error('经纬度超出有效范围。');
  return [lng, lat];
};
const ordered = (rows: Row[], key: string) => {
  if (rows.some(row => !row[key] || !Number.isSafeInteger(Number(row[key])) || Number(row[key]) < 0)
    || new Set(rows.map(row => Number(row[key]))).size !== rows.length) throw Error('站序或轨迹点序号无效或重复。');
  return [...rows].sort((a, b) => Number(a[key]) - Number(b[key]));
};
function group(rows: Row[], key: string) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const entries = groups.get(row[key]);
    if (entries) entries.push(row);
    else groups.set(row[key], [row]);
  }
  return groups;
}
function csv(text: string) {
  const result = Papa.parse<Row>(text, { header: true, delimiter: ',', skipEmptyLines: 'greedy', transformHeader: value, transform: value });
  if (result.errors.length || !result.meta.fields?.length) throw Error('CSV 表格格式无效。');
  return result.data;
}

const bundleSyntax: Options = { ecmaVersion: 'latest' };
const tokenValue = (token: Token) => (token as Token & { value?: unknown }).value;
const bundleOpens = new Set([tokTypes.braceL, tokTypes.bracketL, tokTypes.parenL, tokTypes.dollarBraceL]);
const bundleCloses = new Set([tokTypes.braceR, tokTypes.bracketR, tokTypes.parenR]);

function indexBundle(text: string) {
  // Tokenize the container, then parse individual route literals. Base layers can
  // contain millions of coordinates, so never build a syntax tree for them.
  const tokens = tokenizer(text, bundleSyntax);
  let token = tokens.getToken();
  const advance = () => { token = tokens.getToken(); return token; };
  const scanTo = (boundary: (next: Token) => boolean) => {
    let depth = 0;
    while (token.type !== tokTypes.eof) {
      if (!depth && boundary(token)) return;
      if (bundleOpens.has(token.type)) depth++;
      if (bundleCloses.has(token.type)) depth--;
      advance();
    }
  };
  const entries = new Map<string, { start: number; end: number }>();
  let manifest: number | undefined;
  const isWindow = (next: Token) => next.type === tokTypes.name && tokenValue(next) === 'window';
  const dataBoundary = (next: Token) => next.type === tokTypes.comma || next.type === tokTypes.braceR;
  while (token.type !== tokTypes.eof) {
    scanTo(isWindow);
    if (token.type === tokTypes.eof) break;
    if (advance().type !== tokTypes.dot) continue;
    const field = tokenValue(advance());
    if (advance().type !== tokTypes.eq || advance().type !== tokTypes.braceL) continue;
    if (field === 'MANIFEST') manifest = token.start;
    if (field !== 'DATA') continue;
    entries.clear();
    while (advance().type !== tokTypes.braceR) {
      if (token.type === tokTypes.eof) throw Error('Bundle 的 DATA 未完整结束。');
      const key = tokenValue(token);
      if (typeof key !== 'string' || advance().type !== tokTypes.colon) throw Error('Bundle 的 DATA 条目格式无效。');
      const start = advance().start;
      scanTo(dataBoundary);
      entries.set(key, { start, end: token.start });
      if (token.type === tokTypes.braceR) break;
      if (token.type === tokTypes.eof) throw Error('Bundle 的 DATA 未完整结束。');
    }
    advance();
  }
  return { manifest, entries };
}

function readBundle(text: string): Route[] {
  // Read a whitelist of literals. Never evaluate uploaded JavaScript or load it as a script.
  const { manifest, entries } = indexBundle(text);
  const fields = (node: any) => new Map<string, any>((node?.type === 'ObjectExpression' ? node.properties : [])
    .filter((field: any) => field.type === 'Property' && field.kind === 'init' && !field.computed)
    .map((field: any) => [field.key.name ?? field.key.value, field.value]));
  const literal = (node: any) => node?.type === 'Literal' ? node.value
    : node?.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'Literal'
      && typeof node.argument.value === 'number' ? -node.argument.value : undefined;
  const array = (node: any) => (node?.type === 'ArrayExpression' ? node.elements : []).map(literal);
  const files = fields(manifest === undefined ? undefined : parseExpressionAt(text, manifest, bundleSyntax)).get('files');
  if (files?.type !== 'ArrayExpression' || !entries.size) throw Error('缺少 Bundle 的 MANIFEST 或 DATA。');
  return files.elements.flatMap((row: any): Route[] => {
    const meta = fields(row);
    if (literal(meta.get('category')) !== 'overlay/bus') return [];
    const id = value(literal(meta.get('id')));
    const entry = entries.get(id);
    const data = fields(entry && parseExpressionAt(text.slice(entry.start, entry.end), 0, bundleSyntax));
    const xy = (part: string) => {
      const item = fields(data.get(part)), x = array(item.get('x')), y = array(item.get('y'));
      if (!x.length || x.length !== y.length) throw Error(`线路 ${id} 的坐标数组不匹配。`);
      return { x, y, text: array(item.get('text')) };
    };
    const line = xy('line'), stops = xy('points');
    const path = line.x.flatMap((x: unknown, i: number) => {
      if (x === null && line.y[i] === null && (i === 0 || i === line.x.length - 1)) return [];
      return [point(x, line.y[i])];
    });
    if (stops.text.length !== stops.x.length) throw Error(`线路 ${id} 缺少部分站名。`);
    const first = value(literal(data.get('start_time')) ?? literal(data.get('stime')) ?? literal(data.get('first_time')));
    const last = value(literal(data.get('end_time')) ?? literal(data.get('etime')) ?? literal(data.get('last_time')));
    const scheduleDescription = value(literal(data.get('timedesc')) ?? literal(data.get('scheduleDescription')));
    return [{
      id, name: value(literal(data.get('name')) ?? literal(meta.get('label'))), path,
      stops: stops.x.map((x: unknown, i: number) => ({ name: value(stops.text[i]), point: point(x, stops.y[i]) })),
      ...(first ? { first } : {}),
      ...(last ? { last } : {}),
      ...(scheduleDescription ? { scheduleDescription } : {}),
    }];
  });
}

function checkZip(bytes: Uint8Array, include: (name: string) => boolean, inspectOnly = false) {
  let expanded = 0;
  return unzipSync(bytes, { filter: file => {
    if (!include(file.name)) return false;
    expanded += file.originalSize;
    if (expanded > maxBytes) throw Error('解压后的线路文件超过 64 MB。');
    return !inspectOnly;
  } });
}

function readGtfs(bytes: Uint8Array) {
  const names = ['routes', 'trips', 'stops', 'stop_times', 'shapes', 'agency'];
  const zip = checkZip(bytes, name => names.includes(name.split('/').at(-1)?.replace(/\.txt$/, '') ?? '') && name.endsWith('.txt'));
  const read = (table: string, optional = false) => {
    const paths = Object.keys(zip).filter(name => name.split('/').at(-1) === table + '.txt');
    if (optional && !paths.length) return [];
    if (paths.length !== 1) throw Error(`GTFS 必须包含一份 ${table}.txt。`);
    return csv(new TextDecoder().decode(zip[paths[0]]));
  };
  const routes = new Map(read('routes').filter(row => Number(row.route_type) === 3 || /^7\d\d$/.test(row.route_type)).map(row => [row.route_id, row]));
  const tripStops = group(read('stop_times'), 'trip_id');
  const shapePoints = group(read('shapes'), 'shape_id');
  const stations = new Map(read('stops').map(row => [row.stop_id, row]));
  const seen = new Set<string>(), paths = new Map<string, Point[]>();
  const lines = read('trips').flatMap((trip): Route[] => {
    const route = routes.get(trip.route_id);
    if (!route) return [];
    const stopRows = ordered(tripStops.get(trip.trip_id) ?? [], 'stop_sequence');
    const id = JSON.stringify([trip.route_id, trip.direction_id, trip.shape_id, stopRows.map(row => row.stop_id)]);
    if (seen.has(id)) return [];
    seen.add(id);
    let path = paths.get(trip.shape_id);
    if (!path) {
      const shape = shapePoints.get(trip.shape_id);
      if (!shape?.length) throw Error(`GTFS 班次 ${trip.trip_id} 缺少实际轨迹。`);
      path = ordered(shape, 'shape_pt_sequence').map(row => point(row.shape_pt_lon, row.shape_pt_lat));
      paths.set(trip.shape_id, path);
    }
    return [{ id: trip.trip_id, name: route.route_short_name || route.route_long_name, path,
      stops: stopRows.map(row => {
        const station = stations.get(row.stop_id);
        if (!station) throw Error(`GTFS 缺少站点 ${row.stop_id}。`);
        return { id: row.stop_id, name: station.stop_name, point: point(station.stop_lon, station.stop_lat) };
      }),
    }];
  });
  return { lines, agencyNames: read('agency', true).map(row => row.agency_name).filter(Boolean) };
}

function tableRoutes(lines: Row[], stops: Row[], tracks: Row[]): Route[] {
  const stopsByRoute = group(stops, 'route_id'), tracksByRoute = group(tracks, 'route_id');
  const ids = new Set(lines.map(row => row.route_id));
  if (ids.size !== lines.length || ids.has(undefined) || ids.has('') ||
    [...stopsByRoute.keys(), ...tracksByRoute.keys()].some(id => !ids.has(id))) throw Error('线路方向 ID 重复、缺失或无法关联。');
  return lines.map(row => ({
    id: row.route_id, name: row.name, first: row.first_time, last: row.last_time,
    path: ordered(tracksByRoute.get(row.route_id) ?? [], 'sequence').map(item => point(item.lng, item.lat)),
    stops: ordered(stopsByRoute.get(row.route_id) ?? [], 'sequence').map(item => ({ name: item.name, point: point(item.lng, item.lat) })),
  }));
}

function readCsv(text: string) {
  const rows = group(csv(text), 'type');
  return tableRoutes(rows.get('route') ?? [], rows.get('stop') ?? [], rows.get('track') ?? []);
}

async function readExcel(bytes: Uint8Array) {
  checkZip(bytes, () => true, true);
  const workbook = await readXlsxFile(bytes);
  const table = (sheet: string) => {
    const data = workbook.find(item => item.sheet === sheet)?.data;
    if (!data?.length) throw Error(`Excel 缺少 ${sheet} 工作表。`);
    const fields = data[0].map(value);
    return data.slice(1).filter(row => row.some(cell => value(cell)))
      .map(row => Object.fromEntries(fields.map((field, i) => [field, value(row[i])])));
  };
  return tableRoutes(table('routes'), table('stops'), table('tracks'));
}

function readGeoJson(text: string): Route[] {
  const data = JSON.parse(text);
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw Error('需要 GeoJSON FeatureCollection。');
  const stops: Row[] = [];
  const routes: Route[] = [];
  for (const feature of data.features) {
    const properties = feature?.properties, geometry = feature?.geometry;
    const id = value(properties?.route_id);
    if (geometry?.type === 'Point') {
      const [lng, lat] = point(geometry.coordinates?.[0], geometry.coordinates?.[1]);
      stops.push({ route_id: id, name: value(properties?.name), sequence: value(properties?.sequence), lng: String(lng), lat: String(lat) });
    } else if (geometry?.type === 'LineString' && Array.isArray(geometry.coordinates)) {
      routes.push({ id, name: value(properties?.name), path: geometry.coordinates.map((p: any) => point(p?.[0], p?.[1])),
        first: value(properties?.first_time), last: value(properties?.last_time), stops: [] });
    }
  }
  const byRoute = group(stops, 'route_id');
  const ids = new Set(routes.map(route => route.id));
  if ([...byRoute.keys()].some(id => !ids.has(id))) throw Error('GeoJSON 中有站点无法关联到线路方向。');
  return routes.map(route => ({ ...route, stops: ordered(byRoute.get(route.id) ?? [], 'sequence')
    .map(stop => ({ name: stop.name, point: point(stop.lng, stop.lat) })) }));
}

export async function readCityImportGeometry(file: Blob, format: CityImportFormat, crs: ImportCrs): Promise<CityImportGeometry> {
  if (!['gcj02', 'wgs84', 'bd09'].includes(crs)) throw Error('请选择源文件坐标系。');
  const limit = format === 'bundle' ? maxBundleBytes : maxBytes;
  if (!file.size || file.size > limit) throw Error(`请选择不超过 ${limit / (1024 * 1024)} MB 的文件。`);
  const read = {
    bundle: async () => readBundle(await file.text()),
    geojson: async () => readGeoJson(await file.text()),
    xlsx: async () => readExcel(new Uint8Array(await file.arrayBuffer())),
    csv: async () => readCsv(await file.text()),
  };
  const { lines: routes, agencyNames } = format === 'gtfs'
    ? readGtfs(new Uint8Array(await file.arrayBuffer()))
    : { lines: await read[format](), agencyNames: [] };
  const toMap = ([lng, lat]: Point): Point => {
    if (crs === 'wgs84') return gpsToMap([lng, lat]);
    if (crs === 'bd09') {
      const x = lng - 0.0065, y = lat - 0.006, pi = Math.PI * 3000 / 180;
      const r = Math.hypot(x, y) - 0.00002 * Math.sin(y * pi);
      const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * pi);
      return [r * Math.cos(theta), r * Math.sin(theta)];
    }
    return [lng, lat];
  };
  if (!routes.length || routes.length > 10000) throw Error('文件中没有可导入的公交线路，或线路数超出限制。');
  const ids = new Set<string>();
  const lines = routes.map(route => {
    if (!route.id || ids.has(route.id) || !route.name || route.path.length < 2 || route.path.length > 50000 || route.stops.length < 2 || route.stops.length > 5000
      || route.stops.some(stop => !stop.name)) throw Error(`线路 ${route.name || route.id} 缺少唯一编号、轨迹或有效站点。`);
    ids.add(route.id);
    const via_stops = route.stops.map((stop, index) => {
      const [lng, lat] = toMap(stop.point);
      return { id: stop.id || `${route.id}:${index}`, name: stop.name, location: { lng, lat } };
    });
    const start_stop = via_stops[0].name, end_stop = via_stops.at(-1)!.name;
    const name = /[（(].+--.+[）)]$/.test(route.name) ? route.name : `${route.name}(${start_stop}--${end_stop})`;
    const hours = getOperatingHours({
      stime: route.first,
      etime: route.last,
      timedesc: route.scheduleDescription,
      scheduleDescription: route.scheduleDescription && !route.scheduleDescription.trim().startsWith('{') && !route.scheduleDescription.trim().startsWith('{%22')
        ? route.scheduleDescription
        : undefined,
    });
    return { id: route.id, name, path: route.path.map(toMap), stops: [], via_stops,
      start_stop, end_stop, stime: hours.stime, etime: hours.etime,
      ...(hours.scheduleDescription ? { scheduleDescription: hours.scheduleDescription } : {}) };
  });
  const stops = new Map<string, CityImportGeometry['stops'][number]>();
  for (const line of lines) for (const stop of line.via_stops) {
    const key = `${stop.name}:${stop.location.lng},${stop.location.lat}`;
    stops.set(key, { ...stop, address: line.name });
  }
  if (stops.size > 100000) throw Error('文件中的站点数超出限制。');
  return { lines, stops: [...stops.values()], agencyNames };
}

export async function readCityImport(file: Blob, format: CityImportFormat, city: string, crs: ImportCrs) {
  return makeCityImportDataset(await readCityImportGeometry(file, format, crs), city);
}
