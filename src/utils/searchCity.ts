const MUNICIPALITIES_AND_SARS = new Set([
  '北京市', '上海市', '天津市', '重庆市',
  '香港特别行政区', '澳门特别行政区',
]);

const GENERIC_PROVINCIAL_ADMIN = /直辖县级行政区划?$/;

/** Empty arrays are used for missing administrative fields in some SDK results. */
export function resolveSearchCity(address: any): string {
  const city = typeof address?.city === 'string' ? address.city.trim() : '';
  const district = typeof address?.district === 'string' ? address.district.trim() : '';
  if (city && !GENERIC_PROVINCIAL_ADMIN.test(city)) return city;
  const province = typeof address?.province === 'string' ? address.province.trim() : '';
  if (MUNICIPALITIES_AND_SARS.has(province)) return province;
  // Provincial-direct county-level regions (e.g. 神农架林区, 济源市, 仙桃市, 石河子市, 琼海市)
  // report an empty city (or "省直辖县级行政区划") in AMap and carry their actual name in district.
  if (district) return district;
  return '';
}
