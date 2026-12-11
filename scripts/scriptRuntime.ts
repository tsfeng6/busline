import { pathToFileURL } from 'node:url';

export function buslineDataRoot(env: NodeJS.ProcessEnv = process.env) {
  return env.BUSLINE_DATA_ROOT || '/srv/busline-data';
}

export function isScriptEntry(moduleUrl: string, entry = process.argv[1]) {
  return Boolean(entry && moduleUrl === pathToFileURL(entry).href);
}

export function errorMessage(error: unknown, fallback = '操作失败。') {
  return (error instanceof Error ? error.message : typeof error === 'string' ? error : '') || fallback;
}

export async function runScript(
  task: () => unknown,
  formatError: (error: unknown) => string = errorMessage,
) {
  try {
    await task();
  } catch (error) {
    console.error(formatError(error));
    process.exitCode = 1;
  }
}
