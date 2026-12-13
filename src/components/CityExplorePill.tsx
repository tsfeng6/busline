import { motion } from 'motion/react';
import { Compass } from 'lucide-react';
import { shortCityName } from '../utils/cityExplore';

export function CityExplorePill({ city, onEnter }: { city: string; onEnter: () => void }) {
  const shortName = shortCityName(city);
  if (!shortName) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: -32, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -28, scale: 0.94 }}
      transition={{ type: 'spring', damping: 24, stiffness: 320 }}
      className="pointer-events-none fixed inset-x-0 top-5 z-[55] flex justify-center px-4"
    >
      <button
        type="button"
        onClick={onEnter}
        className="workspace-control pointer-events-auto inline-flex h-[42px] items-center gap-2 rounded-full border border-m3-primary/30 bg-m3-surface/94 px-4 text-[13px] font-extrabold text-m3-primary shadow-[0_8px_24px_-6px_rgba(22,39,67,0.20),0_2px_6px_rgba(52,109,179,0.12)] backdrop-blur-xl hover:bg-m3-primary hover:text-white hover:shadow-[0_10px_28px_-6px_rgba(52,109,179,0.45)]"
      >
        <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">探索{shortName}线路</span>
      </button>
    </motion.div>
  );
}
