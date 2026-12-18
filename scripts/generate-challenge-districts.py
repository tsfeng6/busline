"""Generate lazy district chunks from the same DataV atlas used by game areas."""
import json
import runpy
import sys
from pathlib import Path

atlas = runpy.run_path(str(Path(__file__).with_name('generate-city-boundaries.py')))
out = Path(__file__).resolve().parents[1] / 'src/data/challengeDistricts'
out.mkdir(exist_ok=True)
def read(code):
    if len(sys.argv)>1:
        path = Path(sys.argv[1])/str(code)
        if path.exists():
            return json.loads(path.read_text())
    return atlas['read_features'](code)

index = {}
for province in read(100000):
    code = province['properties']['adcode']
    if not isinstance(code,int) or code in (710000,810000,820000):
        continue
    cities = [province] if code in atlas['CITY_EQUIVALENTS'] else read(code)
    group = {}
    for item in cities:
        p=item['properties']
        if not p.get('childrenNum') or not p.get('name'):
            continue
        parts = [atlas['city_entry'](f) for f in read(p['adcode']) if f['properties'].get('name')]
        group[p['name']] = parts
        index[p['name']] = [str(code)[:2],[entry[0] for entry in parts]]
    (out/f"districts-{str(code)[:2]}.json").write_text(json.dumps(group,ensure_ascii=False,separators=(',',':')))
(out/'index.json').write_text(json.dumps(index,ensure_ascii=False,separators=(',',':')))
print(len(index),sum(len(row[1]) for row in index.values()))
