import type { RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { DrawingEdgePosition, DrawnNode } from '../../utils/routeDrawingGraph';
import type { DrawingMenuSelection } from './drawingState';

type MenuProps = {
  menu: DrawingMenuSelection;
  menuRef: RefObject<HTMLDivElement | null>;
  points: DrawnNode[];
  onClose: () => void;
  onInsert: (edge: DrawingEdgePosition) => void;
  onMove: (id: string) => void;
  onRename: (index: number, name: string) => void;
  onClearStop: (index: number) => void;
  onDeleteEdge: (id: string) => void;
  onDeletePoint: (index: number) => void;
};

const item = 'block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-m3-primary-container';

export function DrawingContextMenu({ menu, menuRef, points, onClose, onInsert, onMove, onRename, onClearStop, onDeleteEdge, onDeletePoint }: MenuProps) {
  const nodeIndex = 'nodeId' in menu ? points.findIndex(node => node.id === menu.nodeId) : -1;
  const node = points[nodeIndex];
  const edge = 'edge' in menu ? menu.edge : undefined;
  const action = (run: () => void) => { onClose(); run(); };
  return createPortal(<div ref={menuRef} aria-label="编辑地图对象" role="group"
    className="fixed z-[205] min-w-40 rounded-xl border border-m3-outline-variant bg-m3-surface p-1 shadow-lg"
    style={{ left: menu.x, top: menu.y }}>
    {edge && <button className={item} type="button" onClick={() => action(() => onInsert(edge))}>在此添加站点</button>}
    {node?.isStop && <>
      <button className={item} type="button" onClick={() => action(() => onMove(node.id))}>移动站点</button>
      <button className={item} type="button" onClick={() => action(() => onRename(nodeIndex, node.name))}>重命名站点</button>
      <button className={item} type="button" onClick={() => action(() => onClearStop(nodeIndex))}>删除站点（保留连线）</button>
    </>}
    <button className={item + ' text-red-700'} type="button" onClick={() => action(() => {
      if (edge) onDeleteEdge(edge.edgeId);
      else onDeletePoint(nodeIndex);
    })}>{edge ? '删除线段' : '删除节点'}</button>
  </div>, document.body);
}
