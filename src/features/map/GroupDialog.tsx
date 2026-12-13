import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

export function GroupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[120] bg-slate-900/40 backdrop-blur-sm pointer-events-auto"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[121] w-[340px] max-w-[calc(100vw-2rem)] bg-m3-surface-container rounded-[2rem] shadow-2xl overflow-hidden flex flex-col pointer-events-auto border border-m3-outline-variant/30 select-none"
          >
            <div className="relative p-4">
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭"
                className="absolute top-3 right-3 z-10 w-8 h-8 flex items-center justify-center rounded-full bg-slate-900/70 text-white hover:bg-slate-900 transition-all shadow-sm"
              >
                <X className="w-4 h-4" />
              </button>
              <img src="/qq-group.jpg" alt="巴士线路图官方 QQ 群二维码" className="w-full rounded-2xl" />
              <p className="mt-3 text-center text-xs font-bold text-slate-600">扫一扫二维码，加入巴士线路图官方交流群</p>
              <p className="mt-1 text-center text-[11px] text-slate-500">群号：994247300</p>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
