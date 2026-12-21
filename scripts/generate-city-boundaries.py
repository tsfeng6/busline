"""Refresh the same-origin city lookup asset from the DataV GeoAtlas (GCJ-02)."""
import base64
import concurrent.futures
import json
import math
import pathlib
import urllib.request

ATLAS = "https://geo.datav.aliyun.com/areas_v3/bound"
CITY_EQUIVALENTS = {110000, 120000, 310000, 500000, 710000, 810000, 820000}
TOLERANCE = 0.00035
TAIWAN_COUNTIES = set("台北市 新北市 基隆市 桃园市 新竹市 新竹县 苗栗县 台中市 彰化县 南投县 "
                      "云林县 嘉义市 嘉义县 台南市 高雄市 屏东县 宜兰县 花莲县 台东县 澎湖县".split())


def read_features(code):
    with urllib.request.urlopen(f"{ATLAS}/{code}_full.json", timeout=15) as response:
        features = json.load(response)["features"]
    if not features:
        raise ValueError(f"Empty administrative source for {code}")
    return features


def simplify(points):
    """Keep corners farther than TOLERANCE degrees from the replacement segment."""
    kept = {0, len(points) - 1}
    pending = [(0, len(points) - 1)]
    while pending:
        start, end = pending.pop()
        x1, y1 = points[start]
        x2, y2 = points[end]
        dx, dy = x2 - x1, y2 - y1
        length = dx * dx + dy * dy
        best, farthest = TOLERANCE ** 2, None
        for index in range(start + 1, end):
            x, y = points[index]
            t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / length)) if length else 0
            distance = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if distance > best:
                best, farthest = distance, index
        if farthest is not None:
            kept.add(farthest)
            pending.extend(((start, farthest), (farthest, end)))
    return [points[index] for index in sorted(kept)]


def encode_ring(points):
    """Use the application's zigzag-varint delta-e6 format."""
    result = bytearray()
    px = py = 0
    for lng, lat in points:
        x, y = round(lng * 1_000_000), round(lat * 1_000_000)
        for delta in (x - px, y - py):
            value = delta * 2 if delta >= 0 else -delta * 2 - 1
            while value >= 128:
                result.append((value & 127) | 128)
                value >>= 7
            result.append(value)
        px, py = x, y
    return base64.b64encode(result).decode("ascii")


def city_entry(feature):
    props, geometry = feature["properties"], feature["geometry"]
    polygons = geometry["coordinates"]
    if geometry["type"] == "Polygon":
        polygons = [polygons]
    elif geometry["type"] != "MultiPolygon":
        raise ValueError(f"Unexpected geometry for {props['adcode']}")
    name = props["name"]
    result = []
    for polygon in polygons:
        rings = []
        for ring in polygon:
            simplified = simplify(ring)
            if len(simplified) < 4:
                simplified = ring
            rings.append(encode_ring(simplified))
        if rings:
            result.append(rings)
    if not result:
        raise ValueError(f"Empty boundary for {name}")
    center = props.get("center")
    if not center or not all(isinstance(coord, (float, int)) and math.isfinite(coord) for coord in center):
        center = polygons[0][0][0]
    return [name, center, result]


def main():
    province_features = [feature for feature in read_features(100000)
                         if isinstance(feature["properties"]["adcode"], int)]
    provincial_codes = [feature["properties"]["adcode"] for feature in province_features
                        if feature["properties"]["adcode"] not in CITY_EQUIVALENTS]
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
        children = list(executor.map(read_features, provincial_codes))
    entries = [city_entry(feature) for feature in province_features
               if feature["properties"]["adcode"] in CITY_EQUIVALENTS]
    for features in children:
        entries.extend(city_entry(feature) for feature in features)
    output = pathlib.Path(__file__).resolve().parents[1] / "public" / "city-boundaries-v1.json"
    # Keep the county layer documented in split-taiwan.ts when refreshing the mainland atlas.
    counties = [row for row in json.loads(output.read_text(encoding="utf-8"))
                if row[0] in TAIWAN_COUNTIES]
    if len(counties) != len(TAIWAN_COUNTIES):
        raise ValueError("Missing Taiwan county boundaries")
    entries = [row for row in entries if row[0] != "台湾省"] + counties
    rows = (json.dumps(entry, ensure_ascii=False, separators=(",", ":")) for entry in entries)
    output.write_text("[\n" + ",\n".join(rows) + "\n]\n", encoding="utf-8")
    print(f"{len(entries)} administrative areas, {output.stat().st_size} bytes")


if __name__ == "__main__":
    main()
