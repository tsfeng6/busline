import { useEffect, useRef, useState } from 'react';
import { PencilLine, X } from 'lucide-react';
import type { StationToRename } from '../utils/stationRename';
import { routeEditRequest } from '../utils/routeEditClient';

type Preview = { version: string; cities: { city: string; directions: number }[] };

export function StationRenameDialog({ station, onClose, onSubmitted }: {
  station: StationToRename; onClose: () => void; onSubmitted: (directions: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const originalName = station.name.replace(/[（(]公交(?:车)?站[）)]$/, '').trim();
  const [name, setName] = useState(originalName);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<Preview>('/station-rename/preview', { method: 'POST', body: station }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setPreview(result); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [station, attempt]);

  const canSubmit = Boolean(preview && name.trim() && name.trim() !== originalName && !busy);

  async function submit() {
    if (!preview || !canSubmit) return;
    setBusy(true);
    setError('');
    try {
      const result = await routeEditRequest<{ directions: number }>('/station-rename', {
        method: 'POST', body: { ...station, newName: name.trim(), version: preview.version },
      });
      onSubmitted(result.directions);
    } catch (error) {
      setError(error instanceof Error ? error.message : '站点更名暂时无法提交。');
      if ((error as { status?: number })?.status === 409) setPreview(undefined);
    } finally { setBusy(false); }
  }

  const directions = preview?.cities.reduce((count, item) => count + item.directions, 0);
  return <dialog ref={dialog} aria-labelledby="station-rename-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    className="workspace-dialog editor-dialog m-auto max-w-[min(92vw,30rem)]">
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <header className="editor-dialog-heading">
        <h2 id="station-rename-title" className="flex items-center gap-2 text-base font-extrabold"><PencilLine size={17} />修改站名</h2>
        <button type="button" aria-label="关闭" disabled={busy} onClick={onClose}
          className="workspace-control grid h-9 w-9 place-items-center rounded-xl bg-m3-surface-container text-m3-primary disabled:opacity-50"><X size={17} /></button>
      </header>
      <div className="space-y-3 p-4 sm:p-5">
        <label className="block space-y-1 text-sm font-bold">新站名
          <input type="text" required maxLength={100} value={name} disabled={busy} onChange={event => setName(event.target.value)}
            className="block w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm" />
        </label>
        {preview && <p className="text-sm text-m3-secondary">「{station.name}」涉及 {directions} 个线路方向
          {preview.cities.length > 1 && `，分布在 ${preview.cities.length} 个城市`}。审核通过并发布后更新站名。</p>}
        {!preview && !error && <p role="status" className="text-sm text-m3-secondary">正在核对途经线路…</p>}
        {error && <p role="alert" className="text-sm text-m3-error">{error}</p>}
        <div className="flex justify-end gap-2">
          {!preview && error && <button type="button" className="workspace-control rounded-xl bg-m3-surface-container px-3 py-2 text-sm font-bold"
            onClick={() => { setError(''); setAttempt(value => value + 1); }}>重新核对</button>}
          <button type="submit" disabled={!canSubmit}
            className="workspace-control rounded-xl bg-m3-primary px-4 py-2 text-sm font-bold text-m3-on-primary disabled:opacity-45">
            {busy ? '正在提交…' : '提交审核'}
          </button>
        </div>
      </div>
    </form>
  </dialog>;
}
