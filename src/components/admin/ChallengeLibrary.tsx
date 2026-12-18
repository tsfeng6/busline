import { useState, useEffect } from 'react';
import { routeEditRequest } from '../../utils/routeEditClient';
import { challengeProvinceLabel, dateText, names, cover, type Challenge } from '../../utils/provinceChallenge';
import { button, panel, primary, input } from './styles';

export type Entry = { id: string; revision: number; title: string; kind: 'draft' | 'template'; updated: number; config: Challenge };
export const libraryRequest = <T,>(action: string, config?: unknown, signal?: AbortSignal) =>
  routeEditRequest<T>('/admin/challenges', { method: 'POST', body: { action, config } }, signal);
export function ChallengeLibrary({ kind, open }: { kind: Entry['kind']; open: (entry: Entry, reuse: boolean) => void }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [query, search] = useState('');
  const [refresh, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    if (refresh > 0) setEntries([]);
    setBusy(true);
    setError('');
    libraryRequest<{ entries: Entry[] }>('library', undefined, controller.signal)
      .then((r) => setEntries(r.entries))
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [refresh]);
  const template = kind === 'template';
  const rows = entries.filter(
    (e) => e.kind === kind && (e.title + challengeProvinceLabel(e.config) + e.config.name).includes(query.trim()),
  );
  async function remove(e: Entry) {
    if (!confirm('删除“' + e.title + '”？已发布的挑战不受影响。')) return;
    setBusy(true);
    setError('');
    try {
      await libraryRequest('removeEntry', { id: e.id, revision: e.revision, kind });
      setEntries((prev) => prev.filter((x) => x.id !== e.id));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <span>
          {template ? '仅自己可见。套用后创建独立挑战，活动时间从今天起算 7 天。' : '仅自己可见。发布成功后，草稿会移出列表。'}
        </span>
        <input
          className={input + ' min-w-0 max-w-full sm:ml-auto'}
          placeholder="搜索名称或省份"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button disabled={busy} onClick={() => reload(refresh + 1)}>
          刷新
        </button>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <div className={panel + ' divide-y divide-slate-200/60'}>
        {!rows.length && !error && (
          <p className="p-8 text-center text-sm text-slate-500">
            {busy
              ? '正在读取…'
              : query
                ? '没有匹配记录'
                : template
                  ? '在挑战编辑页选择「存为模板」，即可重复使用规则。'
                  : '新建挑战时可随时保存草稿。'}
          </p>
        )}
        {rows.map((e) => (
          <section key={e.id} className="flex flex-wrap items-center gap-4 p-4 text-sm">
            <span
              className="grid h-14 w-14 place-items-center rounded-2xl font-bold text-white"
              style={{ background: cover(e.config.design!) }}
            >
              {e.config.province.slice(0, 2)}
            </span>
            <div className="min-w-0 flex-1 basis-52 space-y-1">
              <strong className="break-all text-base">{e.title}</strong>
              <p className="truncate">
                {challengeProvinceLabel(e.config)} · {names(e.config)}
              </p>
              <p className="text-xs text-slate-500">{dateText(e.updated)} 更新</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button disabled={busy} className={primary} onClick={() => open(e, template)}>
                {template ? '使用模板' : '继续编辑'}
              </button>
              <button disabled={busy} className={button} onClick={() => open(e, !template)}>
                {template ? '编辑模板' : '复制为新挑战'}
              </button>
              <button disabled={busy} className="text-red-700" onClick={() => remove(e)}>
                删除
              </button>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
