export const maintenanceNames = {
  map: '线路地图', edit: '线路绘制与审核', game: '巴士猜线',
  planner: '公交规划', explore: '城市线路探索',
  line: '猜线路', station: '猜公交站', accessibility: '看通达度猜公交站',
  city: '看线网猜城市', county: '看线网猜县城', time: '看线网猜运营时间', memory: '记忆默绘', freehand: '记忆手绘',
} as const;
export type MaintenanceKey = keyof typeof maintenanceNames;
export type MaintenanceState = { closed: MaintenanceKey[]; bypass?: boolean };
export const isMaintenanceKey = (key: unknown): key is MaintenanceKey =>
  typeof key === 'string' && Object.hasOwn(maintenanceNames, key);
