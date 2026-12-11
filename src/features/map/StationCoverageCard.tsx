import { AnimatePresence, motion } from 'motion/react';
import { X, Loader2, Search } from 'lucide-react';
import type { CoverageRoutePlan, CoverageSelection, LineCardInfo } from './selectionCards';
import type { StationCoverageDepth } from '../../utils/stationCoverage';

type Props = {
  visible: boolean;
  stationConnectivityCard: CoverageSelection | null;
  setStationConnectivityCard: (selection: CoverageSelection | null) => void;
  clearPriorityCoverage: () => void;
  setConnectivityToast: (message: string | null) => void;
  coverageBusy: boolean;
  coverageActive: boolean;
  coverageStopCount: number;
  coverageRoutePlan: CoverageRoutePlan | null;
  clearCoveragePathOverlay: () => void;
  parseLineInfo: (name: string) => LineCardInfo;
  connectivityToast: string | null;
  executeStationConnectivity: (stop: CoverageSelection['stop'], depth: StationCoverageDepth) => Promise<void>;
  isSearching: boolean;
};

export function StationCoverageCard({
  visible, stationConnectivityCard, setStationConnectivityCard, clearPriorityCoverage, setConnectivityToast,
  coverageBusy, coverageActive, coverageStopCount, coverageRoutePlan, clearCoveragePathOverlay, parseLineInfo,
  connectivityToast, executeStationConnectivity, isSearching,
}: Props) {
  return <AnimatePresence>
    {stationConnectivityCard && visible && (
      <motion.div
        layout
        transition={{ type: "spring", stiffness: 260, damping: 26 }}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 20 }}
        className="fixed bottom-[var(--busline-dock-clearance)] left-4 right-4 md:top-[80px] md:bottom-auto md:left-4 md:right-auto z-[70] pointer-events-auto md:w-[340px]"
      >
        <div className="backdrop-blur-xl bg-m3-surface/98 border border-m3-outline-variant/40 p-4 rounded-[1.75rem] shadow-2xl max-h-[calc(100vh-140px)] overflow-hidden flex flex-col relative select-none">
          <button
            onClick={() => {
              setStationConnectivityCard(null);
              clearPriorityCoverage();
              setConnectivityToast(null);
            }}
            type="button"
            className="absolute top-3 right-3 w-7 h-7 flex items-center justify-center rounded-full bg-m3-surface-container text-m3-outline hover:text-m3-primary hover:bg-m3-primary-container transition-all shadow-xs z-10"
          >
            <X className="w-3.5 h-3.5" />
          </button>

          <div className="mb-3 pr-8">
            <h3 className="text-base font-black text-slate-800 tracking-tight truncate">
              {stationConnectivityCard.stop.name}的通达度
            </h3>
          </div>
          <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-1">
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700">换乘次数</p>
              <div role="group" aria-label="换乘次数" className="flex gap-1 rounded-xl bg-m3-surface-container p-1">
                {([0, 1, 2] as const).map(depth => <button
                  key={depth}
                  type="button"
                  aria-pressed={stationConnectivityCard.depth === depth}
                  disabled={coverageBusy}
                  onClick={() => setStationConnectivityCard({ ...stationConnectivityCard, depth })}
                  className={`flex-1 rounded-lg py-2 text-xs font-bold disabled:opacity-50 ${stationConnectivityCard.depth === depth
                    ? 'bg-m3-surface text-m3-primary shadow-sm' : 'text-slate-600 hover:bg-m3-surface/70'}`}
                >{depth} 次</button>)}
              </div>
              {coverageActive && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-semibold text-slate-600">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#2563EB]" />直达</span>
                    {stationConnectivityCard.depth >= 1 && <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#0D9488]" />1次换乘</span>}
                    {stationConnectivityCard.depth >= 2 && <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#D97706]" />2次换乘</span>}
                  </div>
                  {coverageStopCount > 0 && <span className="tabular-nums text-slate-400">可达 {coverageStopCount} 站</span>}
                </div>
              )}
            </div>

            {coverageRoutePlan && (
              <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-rose-800 truncate">
                    {stationConnectivityCard.stop.name} → {coverageRoutePlan.target}
                  </span>
                  <button type="button" onClick={clearCoveragePathOverlay} className="shrink-0 text-[11px] font-bold text-rose-600 hover:underline">
                    清除路径
                  </button>
                </div>
                <ol className="space-y-1 text-[11px] text-slate-700">
                  {coverageRoutePlan.legs.map((leg, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rose-600 text-[9px] font-bold text-white">{i + 1}</span>
                      <span>
                        乘 <strong>{parseLineInfo(leg.line.name).name}</strong>（{leg.stopsCount} 站）至 <strong>{leg.toStop.name}</strong>
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {connectivityToast && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                {connectivityToast}
              </div>
            )}

            <button
              type="button"
              onClick={() => void executeStationConnectivity(stationConnectivityCard.stop, stationConnectivityCard.depth)}
              disabled={coverageBusy || isSearching}
              className="w-full py-3.5 px-6 rounded-2xl bg-slate-800 text-white font-black text-xs shadow-xl hover:bg-slate-900 transition-all flex items-center justify-center gap-3 disabled:opacity-50"
            >
              {coverageBusy ? <Loader2 className="w-4 h-4 animate-spin text-m3-primary" /> : <Search className="w-4 h-4 text-white" />}
              查询通达度
            </button>
          </div>
        </div>
      </motion.div>
    )}
  </AnimatePresence>;
}
