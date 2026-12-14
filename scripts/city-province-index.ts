import { mkdir, readFile, readdir, readlink, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cityDataKey } from '../src/utils/cityDataset';
import { provinceForCity } from '../src/utils/localTransit';
import { PROVINCE_CITIES } from '../src/data/provinceCities';

const otherDatasets: Record<string, string[]> = {
  '海南省': ['海南诸县'],
  '台湾省': ['台湾数据1', '台湾数据2'],
  '香港特别行政区': ['香港特别行政区'],
  '澳门特别行政区': ['澳门特别行政区'],
  '河南省': ['济源市'],
  '黑龙江省': ['七台河市', '大兴安岭地区'],
  '吉林省': ['延边朝鲜族自治州'],
  '内蒙古自治区': ['兴安盟', '锡林郭勒盟', '阿拉善盟'],
  '湖北省': ['仙桃市', '潜江市', '天门市', '神农架林区', '恩施土家族苗族自治州'],
  '湖南省': ['湘西土家族苗族自治州'],
  '四川省': ['阿坝藏族羌族自治州', '甘孜藏族自治州', '凉山彝族自治州'],
  '贵州省': ['黔东南苗族侗族自治州', '黔南布依族苗族自治州', '黔西南布依族苗族自治州'],
  '云南省': ['大理白族自治州', '楚雄彝族自治州', '红河哈尼族彝族自治州', '文山壮族苗族自治州',
    '西双版纳傣族自治州', '德宏傣族景颇族自治州', '怒江傈僳族自治州', '迪庆藏族自治州'],
  '甘肃省': ['临夏回族自治州', '甘南藏族自治州'],
  '新疆维吾尔自治区': ['石河子市', '五家渠市', '铁门关市', '可克达拉市', '胡杨河市'],
};
const extraProvinces = new Map(Object.entries(otherDatasets).flatMap(([province, names]) =>
  names.map(name => [cityDataKey(name), province] as const)));

export function validateProvinceOverrides(overrides: Record<string, string> = {}) {
  const known = new Set([...Object.keys(PROVINCE_CITIES), ...Object.keys(otherDatasets)]);
  for (const [key, province] of Object.entries(overrides)) {
    if (province && !known.has(province)) throw Error(`Unknown province for ${key}: ${province}`);
  }
}

export async function writeCityProvinceIndex(data: string, overrides: Record<string, string> = {}) {
  const overview = JSON.parse(await readFile(join(data, 'overview-map.json'), 'utf8')) as
    { cities: { city: string; province?: string }[] };
  const known = new Set([...Object.keys(PROVINCE_CITIES), ...Object.keys(otherDatasets)]);
  const saved = new Map(overview.cities.map(entry => [cityDataKey(entry.city), entry]));
  const groups = new Map<string, { id: string; name: string; latest: string }[]>();
  for (const entry of await readdir(data, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const key = entry.name;
    const original = join(data, key);
    const currentPath = entry.isSymbolicLink() ? await readlink(original) : key;
    if (entry.isSymbolicLink()) {
      const [folder, province, dataset, ...rest] = currentPath.split('/');
      if (folder !== 'provinces' || dataset !== key || rest.length || (!known.has(province) && province !== '未归类')) {
        throw Error(`Unexpected snapshot symlink: ${key}`);
      }
    }
    let snapshot;
    try { snapshot = JSON.parse(await readFile(join(data, key, 'latest.json'), 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
    const name = snapshot.header?.city ?? snapshot.city ?? saved.get(key)?.city ?? key;
    if (cityDataKey(name) !== key) throw Error(`Snapshot directory does not match its name: ${key}`);
    const savedProvince = saved.get(key)?.province;
    const override = Object.hasOwn(overrides, key) ? overrides[key] : undefined;
    if (override && !known.has(override)) throw Error(`Unknown province for ${key}: ${override}`);
    const province = override || (savedProvince && known.has(savedProvince) ? savedProvince : undefined)
      || provinceForCity(name) || extraProvinces.get(key)
      || [...known].find(province => province === name || cityDataKey(province) === key)
      || '未归类';
    const target = `provinces/${province}/${key}`;
    if (currentPath !== target) {
      await mkdir(join(data, 'provinces', province), { recursive: true });
      await rm(join(data, target), { recursive: true, force: true });
      await rename(join(data, currentPath), join(data, target));
      if (entry.isSymbolicLink()) await unlink(original);
      await symlink(target, original);
    }
    const datasets = groups.get(province) ?? [];
    datasets.push({ id: key, name, latest: `${encodeURIComponent(province)}/${encodeURIComponent(key)}/latest.json` });
    groups.set(province, datasets);
  }
  const provinces = [];
  await mkdir(join(data, 'provinces'), { recursive: true });
  for (const [name, datasets] of [...groups].sort(([a], [b]) => a.localeCompare(b, 'zh-CN'))) {
    const filename = `${name}.json`;
    datasets.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    const target = join(data, 'provinces', filename);
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ schemaVersion: 1, province: name, datasets }));
    await rename(tmp, target);
    provinces.push({ name, count: datasets.length, index: encodeURIComponent(filename) });
  }
  const indexTarget = join(data, 'provinces', 'index.json');
  const indexTmp = `${indexTarget}.${process.pid}.tmp`;
  await writeFile(indexTmp, JSON.stringify({ schemaVersion: 1, provinces }));
  await rename(indexTmp, indexTarget);
  return provinces;
}
