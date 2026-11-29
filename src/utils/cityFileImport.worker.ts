import { readCityImportGeometry } from './cityFileImport';
import type { CityImportFormat, ImportCrs } from './cityImportFormats';

self.onmessage = async ({ data }: MessageEvent<{ file: File; format: CityImportFormat; crs: ImportCrs }>) => {
  try {
    const geometry = await readCityImportGeometry(data.file, data.format, data.crs);
    self.postMessage({ geometry });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '无法解析文件。' });
  }
};
