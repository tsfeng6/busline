import { motion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';

export function GameLoading({icon:Icon,label,exit}: {icon:LucideIcon; label:string; exit:()=>void}) {
  return <>
    <motion.div
      initial={{ scale: 0.4, opacity: 0, rotate: -40 }}
      animate={{ scale: 1, opacity: 1, rotate: 0 }}
      transition={{ type: 'spring', stiffness: 320, damping: 18 }}
      className="relative flex h-24 w-24 items-center justify-center rounded-[30px] bg-m3-primary text-white shadow-[0_0_70px_rgba(52,109,179,0.75)]"
    >
      <motion.div
        animate={{ scale: [1, 1.28, 1], opacity: [0.8, 0.15, 0.8] }}
        transition={{ duration: 1.05, repeat: Infinity }}
        className="absolute inset-[-18px] rounded-[40px] border-2 border-m3-primary"
      />
      <Icon className="h-10 w-10" />
    </motion.div>
    <motion.p
      role="status"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="text-sm font-black tracking-wide"
    >
      {label}
    </motion.p>
    <button
      type="button"
      onClick={exit}
      className="mt-2 rounded-xl border border-white/35 px-4 py-2 text-xs font-black text-white transition-colors hover:bg-white/10"
    >
      取消并返回菜单
    </button>
  </>;
}
