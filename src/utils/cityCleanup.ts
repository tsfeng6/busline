import type { BusLine } from '../types';
import type { EditableLine, RouteSubmissionItem } from './routeEditClient';

const rules = [
  ['市郊铁路', /市郊铁路|市郊列车|市域(?:铁路|快线|列车)|市郊S\d+/i],
  ['城际铁路', /城际(?:铁路|轨道|动车|列车|线)|城铁|城际$/],
  ['索道缆车', /索道|缆车|缆索铁路/],
  ['扶梯电梯', /扶梯|自动人行道|垂直电梯|观光电梯|大电梯/],
  ['轨道交通', /地铁|轨道交通|轻轨|单轨|磁浮|磁悬浮|有轨电车|云轨|云巴|捷运|轨道\d+号线/],
  ['待核实', /^(?:\d+号线|[srt]\d+(?:号?线)?|[gdc]\d{2,5})$|铁路|机场快轨|机场线|高铁$/i],
] as const;

export function cleanupRow(line: BusLine) {
  const title = line.name.normalize('NFKC').split(/[（(【\[]/)[0].replace(/\s/g, '');
  const bus = /接驳|公交|摆渡|巴士|替代|专线|通勤|班车|微循环|地铁站|火车站|\d路/.test(title);
  const rule = !bus && rules.find(([, pattern]) => pattern.test(title));
  return {
    id: line.id, name: line.name, count: line.stops?.length ?? 0,
    from: line.stops?.[0]?.name || line.start_stop, to: line.stops?.at(-1)?.name || line.end_stop,
    category: rule ? rule[0] : '手动查找',
    match: rule ? title.match(rule[1])?.[0] : '',
  };
}
export type CleanupRow = ReturnType<typeof cleanupRow>;

export function deletionItem(row: CleanupRow, current: EditableLine, snapshot: string): RouteSubmissionItem {
  if (current.pool) throw Error(row.name + ' 已有待审修改，请取消勾选。');
  const { line, target, baseHash } = current;
  if (!target || !baseHash || snapshot !== current.revision || line.id !== row.id || line.name !== row.name)
    throw Error(row.name + ' 方向或版本已变化，请刷新后重新核对。');
  return { target, base: baseHash, line, action: 'delete', reason: '非公交线路清理 · ' + row.category };
}
