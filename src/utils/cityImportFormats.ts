import type { CityDataset } from './cityDataset';

export const importFormats = {
  bundle: { label: '线路数据 Bundle (.js)', accept: '.js' },
  gtfs: { label: 'GTFS Schedule (.zip)', accept: '.zip' },
  geojson: { label: 'GeoJSON (.geojson / .json)', accept: '.geojson,.json' },
  xlsx: { label: '巴士线路图 Excel 模板 (.xlsx)', accept: '.xlsx' },
  csv: { label: '巴士线路图 CSV 模板 (.csv)', accept: '.csv' },
} as const;
export type CityImportFormat = keyof typeof importFormats;
export type ImportCrs = 'gcj02' | 'wgs84' | 'bd09';

export type CityImportDraft = { cityKey: string; dataset: CityDataset; source: string; error?: string };
