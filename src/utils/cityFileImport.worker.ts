import { gzipSync } from 'fflate';
import { readCityImportGeometry } from './cityFileImport';
import { makeCityImportDataset, type CityImportFormat, type ImportCrs } from './cityImportFormats';

type WorkerRequest = {
  file: File;
  format: CityImportFormat;
  crs: ImportCrs;
  city?: string;
  packReplacement?: boolean;
};

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    const geometry = await readCityImportGeometry(data.file, data.format, data.crs);
    if (data.packReplacement) {
      const dataset = makeCityImportDataset(geometry, data.city || '');
      const packed = gzipSync(new TextEncoder().encode(JSON.stringify(dataset)), { level: 6 });
      (self as unknown as Worker).postMessage({ packed, lineDirections: dataset.lines.length, stops: dataset.stops.length }, [packed.buffer]);
      return;
    }
    self.postMessage({ geometry });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '无法解析文件。' });
  }
};
