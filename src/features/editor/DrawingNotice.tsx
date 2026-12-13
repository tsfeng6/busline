import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

export function useDrawingNotice(isDrawingMode: boolean, showSubmitModal: boolean) {
  const [showDrawNotice, setShowDrawNotice] = useState(false);
  const [noticeCountdown, setNoticeCountdown] = useState(0);

  useEffect(() => {
    if (isDrawingMode && !showSubmitModal) {
      const hasSeen = localStorage.getItem('has_seen_draw_notice');
      if (!hasSeen) {
        setShowDrawNotice(true);
        setNoticeCountdown(5);
      }
    }
  }, [isDrawingMode, showSubmitModal]);

  useEffect(() => {
    let timer: number;
    if (showDrawNotice && noticeCountdown > 0) {
      timer = window.setInterval(() => {
        setNoticeCountdown(prev => prev - 1);
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [showDrawNotice, noticeCountdown]);

  const openNoticeManually = () => {
    setShowDrawNotice(true);
    setNoticeCountdown(0);
  };

  return { showDrawNotice, noticeCountdown, openNoticeManually, closeNotice: () => setShowDrawNotice(false) };
}

export function DrawingNotice({ editorPage, noticeCountdown, closeNotice }: {
  editorPage: boolean;
  noticeCountdown: number;
  closeNotice: () => void;
}) {
  return createPortal(
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md pointer-events-auto">
      <div className={`bg-slate-900 border border-slate-700 p-6 md:p-8 rounded-[2.5rem] shadow-2xl w-full max-w-sm md:max-w-md flex flex-col gap-5 text-white animate-in fade-in duration-200 max-h-[85dvh] overflow-y-auto ${editorPage ? 'route-editor-dialog' : ''}`}>
        <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
          <Info className="w-5 h-5 text-emerald-400 shrink-0" />
          <h3 className="text-base font-black tracking-tight text-slate-100">使用绘制功能提示</h3>
        </div>

        <div className="flex flex-col gap-4 text-xs font-medium text-slate-300 leading-relaxed">
          <div className="flex gap-2.5">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-slate-800 text-slate-400 shrink-0 font-bold text-[10px]">1</span>
            <p>请规范绘制，不得绘制违法、违规的不良信息，否则审核将不予通过并追究责任。</p>
          </div>
          <div className="flex gap-2.5">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-slate-800 text-slate-400 shrink-0 font-bold text-[10px]">2</span>
            <p>请勿短期内恶意大量绘制无效线路，否则用户将被禁止使用该功能。</p>
          </div>
          <div className="flex gap-2.5">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-slate-800 text-slate-400 shrink-0 font-bold text-[10px]">3</span>
            <p>该功能当前为测试功能，若您遇到使用上的问题，可通过微信公众号<strong className="text-emerald-400 font-black">“巴士线路图”</strong>进行反馈。</p>
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-800 pt-4 mt-1">
          <button
            type="button"
            disabled={noticeCountdown > 0}
            onClick={() => {
              closeNotice();
              localStorage.setItem('has_seen_draw_notice', 'true');
            }}
            className={`px-6 py-2.5 rounded-xl text-xs font-black transition-all w-full text-center flex items-center justify-center gap-2 select-none
              ${noticeCountdown > 0
                ? 'bg-slate-800 border border-slate-700 text-slate-500 cursor-not-allowed'
                : 'bg-emerald-600 border border-emerald-500 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-500/15 active:scale-95'}`}
          >
            {noticeCountdown > 0 ? `了解并同意 (${noticeCountdown}s)` : '了解并进入'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
