import { Check } from 'lucide-react';
import { STOP_TYPES, STOP_TYPE_LABELS, type StopType } from '../utils/cityDatasetV2';

const colors = {
  standard: 'bg-[#eef5ff] border-[#c6dcfa] text-[#215599] aria-pressed:bg-[#2864ad] aria-pressed:border-[#2864ad]',
  timed: 'bg-[#fff5e5] border-[#f2d3a4] text-[#894405] aria-pressed:bg-[#a75108] aria-pressed:border-[#a75108]',
  hail: 'bg-[#e8f8f4] border-[#b5e2d7] text-[#096656] aria-pressed:bg-[#087463] aria-pressed:border-[#087463]',
} satisfies Record<StopType, string>;

export function StopTypePicker({ value, onChange }: {
  value?: StopType;
  onChange: (type: StopType) => void;
}) {
  return <div role="group" aria-label="站点类型" className="grid grid-cols-3 gap-2">
    {STOP_TYPES.map(type => (
      <button key={type} type="button" aria-pressed={value === type} onClick={() => onChange(type)}
        className={`flex min-h-10 items-center justify-center gap-1 whitespace-nowrap rounded-xl border text-[13px] font-bold
          aria-pressed:text-white enabled:hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-m3-primary disabled:cursor-not-allowed motion-safe:transition-colors ${colors[type]}`}>
        {value === type && <Check size={14} strokeWidth={3} aria-hidden="true" />}
        {STOP_TYPE_LABELS[type]}
      </button>
    ))}
  </div>;
}
