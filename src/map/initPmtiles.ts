import * as maplibregl from 'maplibre-gl';
import { Protocol } from 'pmtiles';

const GLOBAL_KEY = '__BUSLINE_PMTILES_PROTOCOL__';

type GlobalWithPmtiles = typeof globalThis & {
  [GLOBAL_KEY]?: Protocol;
};

/**
 * Idempotently registers the `pmtiles://` protocol on MapLibre GL JS.
 * Safe across React 18/19 StrictMode double-invocation and Vite HMR reloads.
 */
export function initPmtilesProtocol(): Protocol {
  const host = globalThis as GlobalWithPmtiles;
  if (host[GLOBAL_KEY]) {
    return host[GLOBAL_KEY];
  }
  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  host[GLOBAL_KEY] = protocol;
  return protocol;
}
