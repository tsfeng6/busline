export const BUS_CATEGORIES = [
  '城市城乡公交',
  '城乡客运班线',
  '道路客运班线',
  '机场巴士',
  '旅游专线',
  '特定人群班车',
  '其他',
] as const;

export type BusCategory = (typeof BUS_CATEGORIES)[number];

export const STOP_MODES = [
  '逢站必停',
  '响应式停靠',
  '预约响应',
  '招手即停',
] as const;

export type StopMode = (typeof STOP_MODES)[number];

const busCategorySet = new Set<string>(BUS_CATEGORIES);
const stopModeSet = new Set<string>(STOP_MODES);

export function normalizeBusCategory(value: unknown): BusCategory | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return busCategorySet.has(trimmed) ? (trimmed as BusCategory) : undefined;
}

export function normalizeStopMode(value: unknown): StopMode | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return stopModeSet.has(trimmed) ? (trimmed as StopMode) : undefined;
}

export const BUS_CATEGORY_BADGE_CLASSES: Record<BusCategory, string> = {
  '城市城乡公交': 'bg-blue-50 text-blue-700 border-blue-300',
  '城乡客运班线': 'bg-emerald-50 text-emerald-700 border-emerald-300',
  '道路客运班线': 'bg-amber-50 text-amber-800 border-amber-300',
  '机场巴士': 'bg-violet-50 text-violet-700 border-violet-300',
  '旅游专线': 'bg-rose-50 text-rose-700 border-rose-300',
  '特定人群班车': 'bg-cyan-50 text-cyan-800 border-cyan-300',
  '其他': 'bg-slate-100 text-slate-700 border-slate-300',
};

export const BUS_CATEGORY_CHIP_ACTIVE_CLASSES: Record<BusCategory, string> = {
  '城市城乡公交': 'bg-blue-600 text-white border-blue-600 ring-2 ring-blue-300/70 shadow-sm',
  '城乡客运班线': 'bg-emerald-600 text-white border-emerald-600 ring-2 ring-emerald-300/70 shadow-sm',
  '道路客运班线': 'bg-amber-600 text-white border-amber-600 ring-2 ring-amber-300/70 shadow-sm',
  '机场巴士': 'bg-violet-600 text-white border-violet-600 ring-2 ring-violet-300/70 shadow-sm',
  '旅游专线': 'bg-rose-600 text-white border-rose-600 ring-2 ring-rose-300/70 shadow-sm',
  '特定人群班车': 'bg-cyan-600 text-white border-cyan-600 ring-2 ring-cyan-300/70 shadow-sm',
  '其他': 'bg-slate-700 text-white border-slate-700 ring-2 ring-slate-300/80 shadow-sm',
};

export const BUS_CATEGORY_DOT_CLASSES: Record<BusCategory, string> = {
  '城市城乡公交': 'bg-blue-500',
  '城乡客运班线': 'bg-emerald-500',
  '道路客运班线': 'bg-amber-500',
  '机场巴士': 'bg-violet-500',
  '旅游专线': 'bg-rose-500',
  '特定人群班车': 'bg-cyan-500',
  '其他': 'bg-slate-500',
};

export const BUS_CATEGORY_MAP_STYLES: Record<BusCategory, { color: string; alpha: number }> = {
  '城市城乡公交': { color: '#346DB3', alpha: 0.72 },
  '城乡客运班线': { color: '#059669', alpha: 0.76 },
  '道路客运班线': { color: '#D97706', alpha: 0.80 },
  '机场巴士': { color: '#7C3AED', alpha: 0.82 },
  '旅游专线': { color: '#E11D48', alpha: 0.80 },
  '特定人群班车': { color: '#0891B2', alpha: 0.78 },
  '其他': { color: '#64748B', alpha: 0.72 },
};

/** Bottom-to-top stroke order so specialty lines remain visible over dense urban backbones. */
export const BUS_CATEGORY_DRAW_ORDER: readonly BusCategory[] = [
  '城市城乡公交',
  '其他',
  '城乡客运班线',
  '特定人群班车',
  '道路客运班线',
  '旅游专线',
  '机场巴士',
];

export const BUS_CATEGORY_GUIDELINES: Record<BusCategory, string> = {
  '城市城乡公交': '按《城市公共交通分类标准》划分的城市道路公共交通，包括常规公共汽车、快速公共汽车系统、无轨电车，以及按公交化模式运营的城乡公交、镇村公交。',
  '城乡客运班线': '按《道路旅客运输及客运站管理规定》划分的三类、四类客运班线，主要运行于设区的市域或县域内，包括农客、村村通、赶集班等。',
  '道路客运班线': '按《道路旅客运输及客运站管理规定》划分的一类、二类客运班线，主要承担跨省或跨设区的市的城际客运。',
  '机场巴士': '以机场为主要服务对象，连接机场与市区、交通枢纽或周边城市的固定线路，包括市区机场线、机场接驳线、周边城市机场班线。',
  '旅游专线': '以旅游景区、景点为主要起讫点或主要服务目的，具有固定线路、站点、班次或季节性计划的线路，包括城市旅游公交、景区直通车等定线旅游客运。',
  '特定人群班车': '面向学校、单位、驾校、企业、园区、社区等特定人群固定开行的班车，包括校车、单位通勤车、驾校班车、园区及社区班车等。',
  '其他': '不属于以上六类的固定线路，如定制公交及未归入前六类的固定班车等；完全无固定线路、站点、班次的需求响应式公交，因不符合“线路固定率高于90%”的规定，暂不纳入。',
};

export const STOP_MODE_BADGE_CLASS = 'bg-m3-surface-container text-m3-on-surface-variant border-m3-outline-variant/50';
