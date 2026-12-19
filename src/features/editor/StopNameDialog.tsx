import { createPortal } from 'react-dom';
import { StopTypePicker } from '../../components/StopTypePicker';
import type { StopType } from '../../utils/cityDatasetV2';

type Props = {
  editorPage: boolean;
  inserting: boolean;
  namingValue: string;
  setNamingValue: (value: string) => void;
  stopType: StopType;
  setStopType: (value: StopType) => void;
  timedNote: string;
  setTimedNote: (value: string) => void;
  onCancel: () => void;
  handleSaveStopName: () => void;
};

export function StopNameDialog({
  editorPage,
  inserting,
  namingValue,
  setNamingValue,
  stopType,
  setStopType,
  timedNote,
  setTimedNote,
  onCancel,
  handleSaveStopName,
}: Props) {
  return createPortal(
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-slate-950/20 backdrop-blur-sm pointer-events-auto">
      <div className={`bg-slate-900 border border-slate-700 p-6 rounded-3xl shadow-2xl w-full max-w-sm flex flex-col gap-4 text-white max-h-[85dvh] overflow-y-auto ${editorPage ? 'route-editor-dialog' : ''}`}>
        <h3 className="text-base font-black tracking-tight text-center">{inserting ? '添加站点' : '编辑站点信息'}</h3>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold">站点类型</span>
          <StopTypePicker value={stopType} onChange={setStopType} />
          {stopType === 'hail' ? (
            <p className="rounded-xl border border-teal-500/35 bg-teal-500/10 px-3.5 py-2.5 text-xs text-teal-700 font-medium">
              招呼站无需填写站名，保存后将自动生成内部编号并隐藏显示。
            </p>
          ) : (
            <input
              type="text"
              aria-label="站名" placeholder="输入站点名称"
              value={namingValue}
              onChange={e => setNamingValue(e.target.value)}
              className="px-4 py-3 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-blue-500 text-xs font-bold w-full"
              autoFocus
            />
          )}
          {stopType === 'timed' && (
            <input
              type="text"
              maxLength={60}
              aria-label="限时停靠说明" placeholder="限时说明（选填），如工作日 7:00–9:00"
              value={timedNote}
              onChange={e => setTimedNote(e.target.value)}
              className="px-3.5 py-2.5 bg-slate-800 text-white rounded-xl border border-amber-500/50 outline-none focus:border-amber-400 text-xs w-full"
            />
          )}
        </div>
        <div className="flex justify-end gap-3.5 mt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 border border-slate-700 rounded-xl hover:bg-slate-800 text-xs text-slate-300 font-bold"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSaveStopName}
            className="px-5 py-2 rounded-xl bg-emerald-600 border border-emerald-500 hover:bg-emerald-500 text-xs text-white font-black shadow-lg shadow-emerald-500/15"
          >
            确定
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
