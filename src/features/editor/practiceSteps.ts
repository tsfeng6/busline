import type { DrawingSubMode } from './drawingState';

export const practiceSteps = [
  ['落下起点', '拖动地图找一条熟悉的路，直接点路面。第一个点自动成为站点。', 'L'],
  ['画一段直线', '选直线，在同一条路上再点一下。新节点可以控制线路走向。', 'L'],
  ['把节点设为站点', '红线表示末端还没设站。点加站，填站名并选类型。', 'P'],
  ['沿道路吸附', '点磁铁，再点路口另一侧。规划失败时可改用直线画一段，再点跳过。', 'S'],
  ['选择与改名', '点箭头，选中起点，再点加站修改名称或类型。', 'V'],
  ['移动站点', '在选择模式下长按站点，拖到线路上另一处松开。电脑也可以右键移站。', 'V'],
  ['切断一段', '点剪刀，再依次点两个相邻节点。端点会保留。', 'X'],
  ['撤销切断', '点撤销，恢复刚刚切掉的路段。也可以按 Ctrl / ⌘ + Z。', 'undo'],
  ['试试重做', '点重做，再看一次切断后的效果。', 'redo'],
  ['恢复线路', '再撤销一次，接好线路。', 'undo'],
  ['补齐站点', '用选择箭头点末端节点，再点加站。也可以右键线路，在中间插站。', 'P'],
  ['查看站序', '点站序。点站名可定位，铅笔可改名，拖动手柄可互换站名。', 'list'],
  ['检查线路', '收起站序，打开线路信息，核对标签并预览提交。', 'info'],
  ['自由练习', '试试连接首尾成环，或用「更多」删除。删站保留连线，删节点会移除相连路段。', 'free'],
] as const;

export type PracticeSnapshot = {
  points: number; edges: number; stops: number; mode: DrawingSubMode;
  history: string; stationText: string; locations: string; list: boolean; info: boolean;
};

export function completedStep(step: number, prev: PracticeSnapshot, next: PracticeSnapshot) {
  switch (step) {
    case 0: return next.points > prev.points;
    case 1: return next.edges > prev.edges && next.mode === 'straight';
    case 2: case 10: return next.stops > prev.stops;
    case 3: return next.mode === 'snap' && next.edges > prev.edges;
    case 4: return next.stationText !== prev.stationText && next.stops === prev.stops;
    case 5: return next.locations !== prev.locations && next.stops === prev.stops && next.mode === 'select';
    case 6: return next.mode === 'cut' && next.edges < prev.edges && next.history === prev.history;
    case 7: case 9: return next.history === 'undo' && next.edges > prev.edges;
    case 8: return next.history === 'redo' && next.edges < prev.edges;
    case 11: return next.list && !prev.list;
    case 12: return next.info && !prev.info;
    default: return false;
  }
}
