import { createPortal } from 'react-dom';

type Props = {
  editorPage: boolean;
  inserting: boolean;
  namingValue: string;
  setNamingValue: (value: string) => void;
  onCancel: () => void;
  handleSaveStopName: () => void;
};

export function StopNameDialog({ editorPage, inserting, namingValue, setNamingValue, onCancel, handleSaveStopName }: Props) {
  return createPortal(
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-slate-950/20 backdrop-blur-sm pointer-events-auto">
      <div className={`bg-slate-900 border border-slate-700 p-6 rounded-3xl shadow-2xl w-full max-w-sm flex flex-col gap-4 text-white max-h-[85dvh] overflow-y-auto ${editorPage ? 'route-editor-dialog' : ''}`}>
        <h3 className="text-base font-black tracking-tight text-center">{inserting ? '添加站点' : '修改站点名称'}</h3>
        <input
          type="text"
          placeholder="输入站点名称"
          value={namingValue}
          onChange={e => setNamingValue(e.target.value)}
          className="px-4 py-3 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-blue-500 text-xs font-bold w-full"
          autoFocus
        />
        <div className="flex justify-end gap-3.5 mt-2">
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
