import { syncRoutes } from './routeWorkspace';
import type { EditorDraft } from '../../utils/routeEditClient';
import type { StationDraft } from './workspaceSubmission';

export type Workspace = {
  routes: EditorDraft[];
  stations: StationDraft[];
  order: string[];
  active?: string;
  search: string;
};

export function captureWorkspace(routes: EditorDraft[], stations: StationDraft[], order: string[], search: string, live?: EditorDraft): Workspace {
  const active = live && routes.some(row => row.localId === live.localId) ? live : undefined;
  return {
    routes: active ? syncRoutes(routes, active) : routes,
    stations, order, search, active: active?.localId,
  };
}

type RecordData = { revision: string; workspace: Workspace };
export async function openWorkspace(account: string) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('busline-editor-workspaces', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('accounts');
    request.onerror = request.onblocked = () => reject(new Error('Storage unavailable'));
    request.onsuccess = () => resolve(request.result);
  });
  try {
    const record = await new Promise<RecordData | undefined>((resolve, reject) => {
      const tx = db.transaction('accounts');
      const get = tx.objectStore('accounts').get(account);
      tx.oncomplete = () => resolve(get.result);
      tx.onabort = () => reject(tx.error);
    });
    let revision = record?.revision;
    let hasContent = Boolean(record?.workspace.routes.length || record?.workspace.stations.length);
    return {
      initial: record?.workspace,
      close: () => db.close(),
      save: (workspace: Workspace) => new Promise<void>((resolve, reject) => {
        const nonempty = Boolean(workspace.routes.length || workspace.stations.length);
        if (!nonempty && !hasContent && !workspace.search) return resolve();
        hasContent = nonempty;
        const tx = db.transaction('accounts', 'readwrite');
        const store = tx.objectStore('accounts');
        const get = store.get(account);
        const next = crypto.randomUUID();
        get.onsuccess = () => {
          // A second tab must not silently overwrite newer edits.
          if (get.result?.revision !== revision) return tx.abort();
          store.put({ revision: next, workspace }, account);
        };
        tx.oncomplete = () => { revision = next; resolve(); };
        tx.onabort = () => reject(tx.error ?? new Error('Workspace changed'));
      }),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
