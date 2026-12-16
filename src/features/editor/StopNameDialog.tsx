import { createPortal } from 'react-dom';
import { STOP_TYPES, STOP_TYPE_LABELS, type StopType } from '../../utils/cityDatasetV2';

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
          <span className="text-[11px] font-bold opacity-75">站点类型</span>
          <div className="grid grid-cols-3 gap-2">
            {STOP_TYPES.map(type => {
              const active = stopType === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setStopType(type)}
                  className={`px-2.5 py-2 rounded-xl text-xs font-bold border transition ${
                    active
                      ? type === 'timed'
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : type === 'hail'
                          ? 'bg-teal-500/20 border-teal-400 text-teal-200'
                          : 'bg-blue-500/20 border-blue-400 text-blue-200'
                      : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {STOP_TYPE_LABELS[type]}
                </button>
              );
            })}
          </div>
          {stopType === 'hail' ? (
            <p className="rounded-xl border border-teal-500/35 bg-teal-500/10 px-3.5 py-2.5 text-xs text-teal-600 font-medium">
              招呼站无需填写站名，保存后将自动生成内部编号并隐藏显示。
            </p>
          ) : (
            <input
              type="text"
              placeholder="输入站点名称"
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
              placeholder="限时停靠说明（选填，如：仅工作日 07:00-09:00 停靠）"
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
