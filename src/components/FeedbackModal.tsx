import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, MessageSquarePlus, Send, X } from 'lucide-react';

const MAX_LEN = 100;

export function FeedbackModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const charCount = Array.from(draft.trim()).length;
  const rawCharCount = Array.from(draft).length;

  useEffect(() => {
    if (!open) return;
    setError('');
    setSubmitted(false);
  }, [open]);

  const handleSubmit = async () => {
    if (charCount < 1 || charCount > MAX_LEN || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/route-editor/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: draft }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw Error(data?.error || '提交失败，请稍后再试。');
      setDraft('');
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败，请稍后再试。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[130] bg-slate-900/40 backdrop-blur-sm pointer-events-auto"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedback-modal-title"
            initial={{ opacity: 0, scale: 0.92, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 16 }}
            transition={{ type: 'spring', damping: 24, stiffness: 280 }}
            className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[131] w-[calc(100vw-2rem)] max-w-[380px] rounded-[1.75rem] border border-m3-outline-variant/35 bg-m3-surface-container shadow-2xl overflow-hidden pointer-events-auto"
          >
            <div className="flex items-center justify-between gap-2 border-b border-m3-outline-variant/25 px-5 py-4">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-m3-primary-container text-m3-primary">
                  <MessageSquarePlus size={16} />
                </span>
                <div>
                  <h3 id="feedback-modal-title" className="text-sm font-black text-slate-800 leading-tight">
                    意见反馈
                  </h3>
                  <p className="text-[10px] font-medium text-slate-500">
                    无需登录 · 限 100 字 · 每 12 小时可提交一次
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭意见反馈"
                className="grid h-7.5 w-7.5 place-items-center rounded-full bg-m3-surface-container-high text-m3-outline hover:text-m3-primary hover:bg-m3-primary-container transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5">
              {submitted ? (
                <div className="flex flex-col items-center py-4 text-center gap-2.5">
                  <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-100 text-emerald-600">
                    <CheckCircle2 size={24} />
                  </div>
                  <p className="text-sm font-black text-slate-800">感谢你的反馈！</p>
                  <p className="text-xs text-slate-500">我们已收到你的建议，会尽快查看处理。</p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-2 rounded-full bg-m3-primary px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-m3-primary/90 cursor-pointer"
                  >
                    完成
                  </button>
                </div>
              ) : (
                <>
                  <textarea
                    rows={4}
                    autoFocus
                    value={draft}
                    onChange={event => {
                      const chars = Array.from(event.target.value);
                      setDraft(chars.length > MAX_LEN ? chars.slice(0, MAX_LEN).join('') : event.target.value);
                      if (error) setError('');
                    }}
                    onKeyDown={event => {
                      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                        event.preventDefault();
                        void handleSubmit();
                      }
                    }}
                    placeholder="欢迎反馈线路数据问题、功能建议或使用体验…（不超过100字）"
                    className="w-full resize-none rounded-2xl border border-m3-outline-variant/45 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 outline-none focus:border-m3-primary focus:ring-2 focus:ring-m3-primary/15"
                  />
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-semibold tabular-nums ${rawCharCount >= MAX_LEN ? 'text-amber-600' : 'text-slate-400'}`}>
                      {rawCharCount}/{MAX_LEN}
                    </span>
                    <button
                      type="button"
                      disabled={charCount < 1 || charCount > MAX_LEN || submitting}
                      onClick={() => void handleSubmit()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-m3-primary px-4 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-m3-primary/90 disabled:opacity-45 cursor-pointer"
                    >
                      <Send size={12} />
                      {submitting ? '提交中…' : '提交反馈'}
                    </button>
                  </div>
                  {error && (
                    <p className="mt-2.5 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-600 border border-rose-200/70">
                      {error}
                    </p>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
