type RegionCount = { name: string; ips: number; views: number };
const municipalities = new Set(['北京', '上海', '重庆', '天津', '香港', '澳门']);
function locate(location: string) {
  const [country, region, city] = location.trim().split(/\s+/);
  if (!country || country === '本地') return {};
  if (country === '香港' || country === '澳门') return { province: country, city: country };
  if (country === '台湾') return { province: country, city: region };
  if (country !== '中国') return { province: '境外', city: city ? country + ' · ' + city : undefined };
  const province = region?.replace(/(省|市|壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区)$/, '');
  if (!province) return {};
  if (municipalities.has(province)) return { province, city: province };
  return { province, city: city ? province + ' · ' + city.replace(/市$/, '') : undefined };
}

// The query supplies exactly one row per IP, before pagination.
export function visitRegions(rows: Iterable<{ location: string; views: number }>) {
  const provinces = new Map<string, RegionCount>();
  const cities = new Map<string, RegionCount>();
  function add(index: Map<string, RegionCount>, name: string | undefined, views: number) {
    const key = name || '未知地区';
    const entry = index.get(key) ?? { name: key, ips: 0, views: 0 };
    entry.ips++;
    entry.views += views;
    index.set(key, entry);
  }
  for (const row of rows) {
    const place = locate(row.location);
    add(provinces, place.province, row.views);
    add(cities, place.city, row.views);
  }
  const rank = (index: Map<string, RegionCount>) => [...index.values()].sort((a, b) =>
    Number(a.name === '未知地区') - Number(b.name === '未知地区') ||
    b.ips - a.ips || b.views - a.views || a.name.localeCompare(b.name, 'zh-CN'));
  return { provinces: rank(provinces), cities: rank(cities) };
}
