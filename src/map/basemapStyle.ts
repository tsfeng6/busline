import { layers as protomapsLayers, namedFlavor, type Flavor } from '@protomaps/basemaps';
import type { FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

export type BasemapProvider = 'pmtiles' | 'tianditu';

export interface BasemapStyleOptions {
  /** Self-hosted Cloudflare R2 base URL, e.g. `https://tiles.busline.cc`. */
  baseUrl?: string;
  /** Optional Tianditu browser key for fallback or explicit Tianditu mode. */
  tiandituTk?: string;
  /** Hide all place, admin, road, and boundary text labels (used by `/game/`). */
  hideLabels?: boolean;
  /**
   * Set to `true` if `cn-boundaries.pmtiles` also ships full global borders.
   * When `false` (default), OSM borders are masked only inside China & surrounding
   * disputed regions while keeping standard global borders elsewhere.
   */
  cnBoundariesCoversWorld?: boolean;
}

export const DEFAULT_TILES_BASE_URL = (
  import.meta.env.VITE_TILES_BASE_URL || 'https://tiles.busline.cc'
).replace(/\/$/, '');

/**
 * Bounding polygon covering China and all surrounding sensitive/disputed areas
 * (Zangnan / South Tibet, Aksai Chin, Taiwan Strait & Taiwan Province,
 * South China Sea & ten-dash line, Diaoyu Islands).
 * Used with MapLibre's `within` expression to suppress non-standard OSM borders
 * and conflicting country/capital labels while keeping global data outside intact.
 */
const CN_COMPLIANCE_MASK_POLYGON = {
  type: 'Polygon' as const,
  coordinates: [
    [
      [72.0, 2.0],
      [136.5, 2.0],
      [136.5, 54.5],
      [72.0, 54.5],
      [72.0, 2.0],
    ],
  ],
};

/** Tighter polygons for Zangnan & Taiwan where even locality-level OSM labels may conflict. */
const ZANGNAN_MASK_POLYGON = {
  type: 'Polygon' as const,
  coordinates: [
    [
      [91.4, 26.8],
      [97.6, 26.8],
      [97.6, 29.6],
      [91.4, 29.6],
      [91.4, 26.8],
    ],
  ],
};

const TAIWAN_MASK_POLYGON = {
  type: 'Polygon' as const,
  coordinates: [
    [
      [119.2, 21.7],
      [122.2, 21.7],
      [122.2, 25.5],
      [119.2, 25.5],
      [119.2, 21.7],
    ],
  ],
};

/** Low-interference warm cream/gray palette tuned for busline.cc (`#f6f1e7`). */
const BUSLINE_TRANSIT_FLAVOR: Flavor = {
  ...namedFlavor('light'),
  background: '#f6f1e7',
  earth: '#f6f1e7',
  park_a: '#eceee4',
  park_b: '#e8ebe0',
  wood_a: '#e7eae0',
  wood_b: '#e7eae0',
  scrub_a: '#eceee5',
  scrub_b: '#eceee5',
  hospital: '#f3ede7',
  industrial: '#efeae0',
  school: '#f1ece2',
  pedestrian: '#f2ede3',
  water: '#dbe6f0',
  buildings: '#ece7dc',
  minor_service_casing: '#e2dcd0',
  minor_casing: '#ddd7ca',
  link_casing: '#d7d0c2',
  major_casing_early: '#d5cebf',
  major_casing_late: '#d0c8b8',
  highway_casing_early: '#cbc3b2',
  highway_casing_late: '#c7beac',
  other: '#fbf9f4',
  minor_service: '#faf8f2',
  minor_a: '#fdfcf9',
  minor_b: '#fdfcf9',
  link: '#ffffff',
  major: '#ffffff',
  highway: '#fffdf8',
  railway: '#d0cabd',
  boundaries: '#9aa4b2',
  roads_label_minor: '#737f91',
  roads_label_minor_halo: '#f6f1e7',
  roads_label_major: '#5a6678',
  roads_label_major_halo: '#f6f1e7',
  subplace_label: '#6f7b8c',
  subplace_label_halo: '#f6f1e7',
  city_label: '#475569',
  city_label_halo: '#f6f1e7',
  state_label: '#5c697a',
  state_label_halo: '#f6f1e7',
  country_label: '#3c4a5e',
  address_label: '#8590a0',
  address_label_halo: '#f6f1e7',
};

const ZH_PREFERRED_NAME = [
  'coalesce',
  ['get', 'name:zh-Hans'],
  ['get', 'name:zh'],
  ['get', 'name'],
];

function combineFilters(existing: FilterSpecification | undefined, extra: FilterSpecification): FilterSpecification {
  if (!existing) return extra;
  return ['all', existing, extra] as FilterSpecification;
}

function sanitizeProtomapsLayers(
  rawLayers: LayerSpecification[],
  { hideLabels = false, cnBoundariesCoversWorld = false }: Pick<BasemapStyleOptions, 'hideLabels' | 'cnBoundariesCoversWorld'>,
): LayerSpecification[] {
  const result: LayerSpecification[] = [];

  for (const raw of rawLayers) {
    // 1. Hide commercial POIs to keep the map uncluttered for bus routes
    const sourceLayer = 'source-layer' in raw ? raw['source-layer'] : undefined;
    if (sourceLayer === 'pois' || raw.id.startsWith('pois')) {
      continue;
    }

    // 2. Game mode: hide all text/symbol layers to prevent answer spoilers
    if (hideLabels && raw.type === 'symbol') {
      continue;
    }

    // 3. Boundaries: either drop completely or mask China & surrounding disputed regions
    if (sourceLayer === 'boundaries' || raw.id.startsWith('boundaries')) {
      if (cnBoundariesCoversWorld) continue;
      const maskFilter: FilterSpecification = [
        'all',
        ['!=', ['get', 'disputed'], true],
        ['!', ['within', CN_COMPLIANCE_MASK_POLYGON]],
      ];
      result.push({
        ...raw,
        filter: combineFilters('filter' in raw ? raw.filter : undefined, maskFilter),
      } as LayerSpecification);
      continue;
    }

    // 4. Places: strip conflicting country/state/capital/Zangnan labels in China region
    if (sourceLayer === 'places' || raw.id.startsWith('places')) {
      const placeCleanFilter: FilterSpecification = [
        'all',
        // Exclude OSM country & region/state labels inside China compliance mask (rendered by cn_boundaries)
        [
          '!',
          [
            'all',
            ['within', CN_COMPLIANCE_MASK_POLYGON],
            ['in', ['get', 'kind'], ['literal', ['country', 'region', 'state', 'province']]],
          ],
        ],
        // Exclude OSM national-capital marking for Taipei (rendered as provincial capital by cn_boundaries)
        [
          '!',
          [
            'all',
            ['within', TAIWAN_MASK_POLYGON],
            ['==', ['get', 'capital'], 2],
          ],
        ],
        // Exclude non-standard OSM labels inside Zangnan (rendered in standard Chinese by cn_boundaries)
        ['!', ['within', ZANGNAN_MASK_POLYGON]],
      ];
      const nextLayer = {
        ...raw,
        filter: combineFilters('filter' in raw ? raw.filter : undefined, placeCleanFilter),
      } as LayerSpecification;
      if (nextLayer.type === 'symbol' && nextLayer.layout && 'text-field' in nextLayer.layout) {
        nextLayer.layout = { ...nextLayer.layout, 'text-field': ZH_PREFERRED_NAME as never };
      }
      result.push(nextLayer);
      continue;
    }

    // 5. Ordinary road & water labels: prefer Simplified Chinese
    if (raw.type === 'symbol' && raw.layout && 'text-field' in raw.layout) {
      result.push({
        ...raw,
        layout: { ...raw.layout, 'text-field': ZH_PREFERRED_NAME as never },
      });
      continue;
    }

    result.push(raw);
  }

  return result;
}

function buildCnBoundaryLayers(hideLabels: boolean): LayerSpecification[] {
  const layers: LayerSpecification[] = [
    // Provincial borders (Taiwan Province rendered at provincial level with zero national border)
    {
      id: 'cn_provincial_border',
      type: 'line',
      source: 'cn_boundaries',
      'source-layer': 'cn_provincial_border',
      minzoom: 2,
      paint: {
        'line-color': '#94a0b0',
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 8, 1.1, 12, 1.4],
        'line-dasharray': [4, 2.5],
        'line-opacity': 0.85,
      },
    },
    // South China Sea ten-dash line
    {
      id: 'cn_nine_dash_line',
      type: 'line',
      source: 'cn_boundaries',
      'source-layer': 'cn_nine_dash_line',
      minzoom: 2,
      paint: {
        'line-color': '#4d5c70',
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.3, 7, 2.0],
        'line-dasharray': [6, 3],
        'line-opacity': 0.92,
      },
    },
    // Standard China national boundary (including Zangnan, Aksai Chin, etc.)
    {
      id: 'cn_national_border',
      type: 'line',
      source: 'cn_boundaries',
      'source-layer': 'cn_national_border',
      minzoom: 1,
      paint: {
        'line-color': '#475569',
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.0, 6, 1.6, 10, 2.2],
        'line-opacity': 0.95,
      },
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
    },
  ];

  if (!hideLabels) {
    layers.push(
      // Country name ("中国")
      {
        id: 'cn_admin_label_country',
        type: 'symbol',
        source: 'cn_boundaries',
        'source-layer': 'cn_admin_labels',
        maxzoom: 6,
        filter: ['==', ['get', 'kind'], 'country'],
        layout: {
          'text-field': ['coalesce', ['get', 'name_zh'], ['get', 'name']],
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 2, 13, 5, 18],
          'text-letter-spacing': 0.25,
        },
        paint: {
          'text-color': '#334155',
          'text-halo-color': '#f6f1e7',
          'text-halo-width': 1.8,
        },
      },
      // Province / Municipality / Autonomous Region / SAR names (including "台湾省")
      {
        id: 'cn_admin_label_province',
        type: 'symbol',
        source: 'cn_boundaries',
        'source-layer': 'cn_admin_labels',
        minzoom: 3.5,
        maxzoom: 9,
        filter: ['==', ['get', 'kind'], 'province'],
        layout: {
          'text-field': ['coalesce', ['get', 'name_zh'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10.5, 7, 13],
        },
        paint: {
          'text-color': '#526074',
          'text-halo-color': '#f6f1e7',
          'text-halo-width': 1.5,
        },
      },
      // Provincial capitals / seats (including "台北" with provincial capital styling)
      {
        id: 'cn_admin_label_capital',
        type: 'symbol',
        source: 'cn_boundaries',
        'source-layer': 'cn_admin_labels',
        minzoom: 4,
        maxzoom: 12,
        filter: ['==', ['get', 'kind'], 'capital'],
        layout: {
          'text-field': ['coalesce', ['get', 'name_zh'], ['get', 'name']],
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 8, 12.5, 11, 14],
        },
        paint: {
          'text-color': '#334155',
          'text-halo-color': '#f6f1e7',
          'text-halo-width': 1.5,
        },
      },
      // Standard labels for Zangnan, South China Sea islands, Diaoyu Islands, etc.
      {
        id: 'cn_admin_label_special',
        type: 'symbol',
        source: 'cn_boundaries',
        'source-layer': 'cn_admin_labels',
        minzoom: 3.5,
        filter: ['in', ['get', 'kind'], ['literal', ['region_label', 'island', 'sea_label']]],
        layout: {
          'text-field': ['coalesce', ['get', 'name_zh'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 8, 12],
        },
        paint: {
          'text-color': '#475569',
          'text-halo-color': '#f6f1e7',
          'text-halo-width': 1.5,
        },
      },
    );
  }

  return layers;
}

/**
 * Self-hosted dual-source PMTiles vector basemap (`tiles.busline.cc`).
 * Zero requests to `openstreetmap.org` or third-party blocked domains.
 */
export function buildPmtilesBasemapStyle(options: BasemapStyleOptions = {}): StyleSpecification {
  const baseUrl = (options.baseUrl || DEFAULT_TILES_BASE_URL).replace(/\/$/, '');
  const hideLabels = Boolean(options.hideLabels);
  const cnBoundariesCoversWorld = Boolean(options.cnBoundariesCoversWorld);

  const rawProtomaps = protomapsLayers('protomaps', BUSLINE_TRANSIT_FLAVOR, {
    lang: 'zh-Hans',
  }) as unknown as LayerSpecification[];

  const sanitized = sanitizeProtomapsLayers(rawProtomaps, {
    hideLabels,
    cnBoundariesCoversWorld,
  });

  const cnLayers = buildCnBoundaryLayers(hideLabels);

  return {
    version: 8,
    glyphs: `${baseUrl}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${baseUrl}/sprites/v4/light`,
    sources: {
      protomaps: {
        type: 'vector',
        url: `pmtiles://${baseUrl}/basemap.pmtiles`,
        attribution: '© OpenStreetMap contributors · © Protomaps',
      },
      cn_boundaries: {
        type: 'vector',
        url: `pmtiles://${baseUrl}/cn-boundaries.pmtiles`,
        attribution: '标准界线来源：自然资源部标准地图/天地图',
      },
    },
    layers: [...sanitized, ...cnLayers],
  };
}

function tdtWmtsUrls(layer: string, tk: string): string[] {
  return [0, 1, 2, 3, 4, 5, 6, 7].map(
    s =>
      `https://t${s}.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${encodeURIComponent(tk)}`,
  );
}

/**
 * Tianditu raster fallback/optional basemap style (CGCS2000/WGS-84).
 * Styled with GPU desaturation to match busline.cc's warm `#f6f1e7` aesthetic.
 */
export function buildTiandituFallbackStyle(
  tk: string,
  options: Pick<BasemapStyleOptions, 'hideLabels'> = {},
): StyleSpecification {
  const hideLabels = Boolean(options.hideLabels);
  if (!tk) {
    return {
      version: 8,
      sources: {},
      layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f6f1e7' } }],
    };
  }
  const sources: Record<string, StyleSpecification['sources'][string]> = {
    tdt_vec: { type: 'raster', tiles: tdtWmtsUrls('vec', tk), tileSize: 384, maxzoom: 18 },
    tdt_img: { type: 'raster', tiles: tdtWmtsUrls('img', tk), tileSize: 384, maxzoom: 18 },
    tdt_cia: { type: 'raster', tiles: tdtWmtsUrls('cia', tk), tileSize: 384, maxzoom: 18 },
  };
  const layers: LayerSpecification[] = [
    {
      id: 'tdt_vec',
      type: 'raster',
      source: 'tdt_vec',
      paint: {
        'raster-saturation': -0.92,
        'raster-brightness-min': 0.22,
        'raster-brightness-max': 1.0,
        'raster-contrast': -0.18,
        'raster-opacity': 1,
      },
    },
  ];
  if (!hideLabels) {
    sources.tdt_cva = { type: 'raster', tiles: tdtWmtsUrls('cva', tk), tileSize: 384, maxzoom: 18 };
    layers.push({
      id: 'tdt_cva',
      type: 'raster',
      source: 'tdt_cva',
      paint: { 'raster-saturation': -0.85, 'raster-opacity': 0.85 },
    });
  }
  layers.push(
    {
      id: 'tdt_img',
      type: 'raster',
      source: 'tdt_img',
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 1 },
    },
    {
      id: 'tdt_cia',
      type: 'raster',
      source: 'tdt_cia',
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 1 },
    },
  );
  return { version: 8, sources, layers };
}

export function buildBasemapStyle(
  provider: BasemapProvider,
  options: BasemapStyleOptions = {},
): StyleSpecification {
  if (provider === 'tianditu') {
    return buildTiandituFallbackStyle(options.tiandituTk || '', options);
  }
  return buildPmtilesBasemapStyle(options);
}
