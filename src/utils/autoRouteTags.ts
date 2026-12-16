import type { BusCategory, StopMode } from './routeTags';

const AIRPORT_RE = /(?:机场|航站楼|候机楼|空港|航空)(?:专线|快线|大巴|巴士|接驳|班线|线|\d+号线|\d+路|直通车)|^(?:机场|空港)\d*[号路]?线?$|(?:机场|候机楼).*[-–—~至到]|[-–—~至到].*(?:机场|候机楼)/;
const TOURIST_RE = /(?:旅游|观光|景区|游览|风景|古镇|温泉|滑雪|赏花|红叶|双层观光|都市观光|铛铛车)(?:专线|快线|公交|巴士|直通车|环线|线|\d+路?|\d+号?)|^(?:旅游|观光|游)\d+[路号线]?$|^游[A-Za-z]?\d+|旅游集散中心|景区直通车/;
const SHUTTLE_RE = /(?:校车|通学|学生|校园|大学城|通勤|驾校|园区|工业园|科技园|软件园|产业园|厂区|企业|员工|通医|就医|医院)(?:专线|快线|班车|巴士|公交|微巴|线|\d+路?|\d+号?)|^(?:通学|通勤|通医|校车|驾校|班车)\d*|(?:学校|中学|小学|大学|学院|医院|驾校).*接驳/;
const INTERCITY_EXPLICIT_RE = /(?:跨省|省际|长途|高速快巴|城际客运)/;
const INTERCITY_TERMINAL_RE = /(?:汽车总站|客运总站|长途汽车站).*[-–—~至到]|[-–—~至到].*(?:汽车总站|客运总站|长途汽车站)/;
const INTERCITY_CROSS_RE = /(?:城际|快巴|客运|汽车站|长途)/;
const RURAL_PASSENGER_RE = /(?:农客|农村客运|乡村客运|乡镇客运|村村通|赶集|客运班线|县际|县乡|乡际|镇村客运|客运\d+路?)/;
const OTHER_CUSTOM_RE = /(?:定制公交|定制专线|定制快线|定制班车|定制\d+|如约巴士|如约\d+|e巴士|E巴士|优巴|祭扫专线|扫墓专线|春运专线|临时摆渡|临时点对点)/;
const URBAN_TRANSIT_RE = /(?:\d+[A-Za-z]?路|BRT|快速公交|无轨电车|有轨电车|电车|微巴|夜班|夜\d+|高峰\d*|假日\d*|干线|支线|环线|快线|快巴|专线|公交|巴士|城乡|镇村|接驳|^[KBGMDSTYZXFWCJLNPQRVE]\d+)/i;

export function inferBusCategory(name?: string | null, options?: { crossCity?: boolean }): BusCategory | undefined {
  const raw = String(name ?? '').trim();
  if (!raw) return undefined;
  const base = raw.split(/[（(]/)[0].trim() || raw;

  if (AIRPORT_RE.test(raw)) return '机场巴士';
  if (TOURIST_RE.test(raw)) return '旅游专线';
  if (SHUTTLE_RE.test(raw)) return '特定人群班车';
  if (INTERCITY_EXPLICIT_RE.test(raw)) return '道路客运班线';
  if (!/公交/.test(raw) && INTERCITY_TERMINAL_RE.test(raw)) return '道路客运班线';
  if (options?.crossCity && !/公交/.test(raw) && INTERCITY_CROSS_RE.test(raw)) return '道路客运班线';
  if (RURAL_PASSENGER_RE.test(raw)) return '城乡客运班线';
  if (OTHER_CUSTOM_RE.test(raw)) return '其他';
  if (URBAN_TRANSIT_RE.test(base) || URBAN_TRANSIT_RE.test(raw)) return '城市城乡公交';
  return undefined;
}

export function inferStopMode(name?: string | null): StopMode | undefined {
  const raw = String(name ?? '').trim();
  if (!raw) return undefined;
  if (/响应式/.test(raw)) return '响应式停靠';
  if (/招手即停/.test(raw)) return '招手即停';
  if (/预约响应|网约公交/.test(raw)) return '预约响应';
  return undefined;
}
