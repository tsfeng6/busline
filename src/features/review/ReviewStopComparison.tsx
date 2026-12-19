import { STOP_TYPE_LABELS } from '../../utils/cityDatasetV2';
import { stopTagKey, type StopTags } from '../../utils/stopTags';
function describe(stop: StopTags) {
  return [STOP_TYPE_LABELS[stop.stopType ?? 'standard'], stop.stopType === 'timed' && stop.timedNote].filter(Boolean).join(' · ');
}
import { useMemo } from 'react';
import type { BusLine } from '../../types';
import { reviewStopDiff, type StopChange } from './reviewStopDiff';

const styles: Record<StopChange, { dot: string; line: string; label: string }> = {
  same: { dot: 'bg-m3-primary-container', line: 'bg-m3-outline-variant', label: '' },
  removed: { dot: 'bg-red-600', line: 'bg-red-500', label: '删除' },
  added: { dot: 'bg-emerald-600', line: 'bg-emerald-500', label: '新增' },
  changed: { dot: 'bg-amber-600', line: 'bg-amber-500', label: '站点修改' },
  rerouted: { dot: 'bg-violet-600', line: 'bg-violet-500', label: '区间改线' },
};

export function ReviewStopComparison({ before, after, checkGeometry }: {
  before: BusLine | null; after: BusLine | null; checkGeometry: boolean;
}) {
  const rows = useMemo(() => reviewStopDiff(before, after, checkGeometry), [before, after, checkGeometry]);
  const active = [...new Set(rows.flatMap(row => [row.change, row.fromPrevious]))].filter(change => change !== 'same');
  if (!rows.length) return null;
  return <section aria-label="站点对照" className="mt-3 space-y-2">
    {!!active.length && <div className="flex flex-wrap gap-x-2.5 gap-y-1">
      {active.map(change => <span key={change} className="inline-flex items-center gap-1">
        <span className={`h-2 w-2 rounded-full ${styles[change].dot}`} />{styles[change].label}
      </span>)}
    </div>}
    <ol className="max-h-80 overflow-y-auto rounded-lg bg-m3-surface">
      {rows.map(({ before: left, after: right, change, fromPrevious }, i) => {
        const changeTags = stopTagKey(left?.stop ?? {}) !== stopTagKey(right?.stop ?? {});
        return <li key={i} className="grid min-h-8 grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1fr)] items-center gap-1 px-1.5">
          <span className="break-words py-1 text-right">
            {left ? <><span className="text-m3-secondary">{left.index + 1}. </span>{left.stop.name}{changeTags && ' · ' + describe(left.stop)}</> : '—'}
          </span>
          <span className="relative flex h-full items-center justify-center">
            {i > 0 && <span className={`absolute bottom-1/2 top-0 w-0.5 ${styles[fromPrevious].line}`} />}
            {i < rows.length - 1 && <span className={`absolute bottom-0 top-1/2 w-0.5 ${styles[rows[i + 1].fromPrevious].line}`} />}
            <span className={`relative size-2.5 rounded-full border border-m3-surface ${styles[change].dot}`} />
            {change !== 'same' && <span className="sr-only">{styles[change].label}</span>}
            {fromPrevious === 'rerouted' && <span className="sr-only">上一区间改线</span>}
          </span>
          <span className="break-words py-1">
            {right ? <><span className="text-m3-secondary">{right.index + 1}. </span>{right.stop.name}{changeTags && ' · ' + describe(right.stop)}</> : '—'}
          </span>
        </li>;
      })}
    </ol>
  </section>;
}
