"""Generate same-origin game boundaries from the same GCJ-02 atlas as the map."""
import concurrent.futures
import json
import math
from pathlib import Path
import runpy

atlas = runpy.run_path(str(Path(__file__).with_name('generate-city-boundaries.py')))
output = Path(__file__).resolve().parents[1] / 'src/data/gameAreas'
existing = {'北京市', '上海市', '保定市', '乌鲁木齐市', '宜昌市'}
cores = {
    '天津市': '和平区 河东区 河西区 南开区 河北区 红桥区'.split(),
    '重庆市': '渝中区 大渡口区 江北区 九龙坡区 沙坪坝区 南岸区 北碚区 渝北区 巴南区'.split(),
    '永州市': ['冷水滩区', '零陵区'],
}


def select(city):
    code, name, center = (city[k] for k in ('adcode', 'name', 'center'))
    if name in existing or not city.get('childrenNum') or code in (710000, 810000, 820000):
        return []
    parts = atlas['read_features'](code)
    if name in cores:
        selected = [f for f in parts if f['properties']['name'] in cores[name]]
        assert len(selected) == len(cores[name]), name
        return selected

    def distance(f):
        x, y = f['properties']['center']
        return 111 * math.hypot((x-center[0])*math.cos(math.radians(center[1])), y-center[1])

    # A prefecture with no municipal districts uses its seat, never its densest county.
    districts = [f for f in parts if f['properties']['name'].endswith('区')
                 and not f['properties']['name'].endswith('林区')]
    if not districts:
        return [min(parts, key=distance)]
    return [f for f in districts if distance(f) <= 30] or [min(districts, key=distance)]


def main():
    provinces = [f for f in atlas['read_features'](100000) if isinstance(f['properties']['adcode'], int)]
    cities = []
    for f in provinces:
        code = f['properties']['adcode']
        cities.extend([f] if code in atlas['CITY_EQUIVALENTS'] else atlas['read_features'](code))
    properties = [f['properties'] for f in cities if f['properties'].get('center')]
    output.mkdir(exist_ok=True)
    groups = {}
    index = {}
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        for city, parts in zip(properties, pool.map(select, properties)):
            name = city['name']
            # Predefined district polygons still need a city center for the game map.
            province = str(city['adcode'])[:2]
            if parts:
                groups.setdefault(province, {})[name] = [atlas['city_entry'](f) for f in parts]
            index[name] = [province if parts else '', city['center']]
    for key, group in groups.items():
        (output / ('province-'+key+'.json')).write_text(json.dumps(group, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    (output / 'centers.json').write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    print(len(index), len(groups))


if __name__ == '__main__':
    main()
