import { normalizeCityDataset, type CityDataset } from './cityDataset';
import type { StagedCityUpload } from './cityUploadClient';

export const importFormats = {
  bundle: { label: '线路数据 Bundle (.js)', accept: '.js' },
  gtfs: { label: 'GTFS Schedule (.zip)', accept: '.zip' },
  geojson: { label: 'GeoJSON (.geojson / .json)', accept: '.geojson,.json' },
  xlsx: { label: '巴士线路图 Excel 模板 (.xlsx)', accept: '.xlsx' },
  csv: { label: '巴士线路图 CSV 模板 (.csv)', accept: '.csv' },
} as const;
export type CityImportFormat = keyof typeof importFormats;
export type ImportCrs = 'gcj02' | 'wgs84' | 'bd09';

export type CityImportDraft = { cityKey: string; dataset: CityDataset; source?: string; error?: string; staged?: StagedCityUpload };

export type CityImportGeometry = Pick<CityDataset, 'lines' | 'stops'> & { agencyNames: string[] };

export function makeCityImportDataset(geometry: CityImportGeometry, city: string): CityDataset {
  return normalizeCityDataset({
    schemaVersion: 1, city, scope: 'city', capturedAt: new Date().toISOString(), coverage: 'observed',
    filtered: false, retrievalComplete: false, lines: geometry.lines, stops: geometry.stops,
  });
}
