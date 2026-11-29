import { readCityImport } from './cityFileImport';
import type { CityImportFormat, ImportCrs } from './cityImportFormats';

self.onmessage = async ({ data }: MessageEvent<{ file: File; format: CityImportFormat; city: string; crs: ImportCrs }>) => {
  try {
    const dataset = await readCityImport(data.file, data.format, data.city, data.crs);
    self.postMessage({ dataset });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '无法解析文件。' });
  }
};
