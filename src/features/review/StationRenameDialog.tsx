import { useEffect, useRef, useState } from 'react';
import { PencilLine, X } from 'lucide-react';
import type { StationToRename } from '../../utils/stationRename';
import { compressImageToBase64 } from '../../utils/compressImageToBase64';
import { routeEditRequest } from '../../utils/routeEditClient';

import { ContributionFields } from './ContributionFields';
import { contributionForSubmit, emptyContribution } from '../../utils/contributionAgreement';

type Preview = { version: string; cities: { city: string; directions: number }[] };

export function StationRenameDialog({ station, onClose, onSubmitted }: {
  station: StationToRename; onClose: () => void; onSubmitted: (directions: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const originalName = station.name.replace(/[（(]公交(?:车)?站[）)]$/, '').trim();
  const [name, setName] = useState(originalName);
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [readingPhotos, setReadingPhotos] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [contributionInput, setContributionInput] = useState(emptyContribution);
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

  const contribution = contributionForSubmit(contributionInput);
  const canSubmit = Boolean(contribution && preview && name.trim() && name.trim() !== originalName && reason.trim() && !busy && !readingPhotos);

  async function submit() {
    if (!preview || !canSubmit || !contribution) return;
    setBusy(true);
    setError('');
    try {
      const result = await routeEditRequest<{ directions: number }>('/station-rename', {
        method: 'POST', body: { ...station, newName: name.trim(), version: preview.version, reason: reason.trim(), photos, contribution },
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
    className="workspace-dialog editor-dialog m-auto max-h-[90dvh] max-w-[min(92vw,30rem)] overflow-y-auto">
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
        <label className="block space-y-1 text-sm font-bold">修改理由
          <textarea required maxLength={2000} rows={3} value={reason} disabled={busy} onChange={event => setReason(event.target.value)}
            placeholder="说明站名为何需要修改"
            className="block w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm" />
        </label>
        <div className="space-y-2">
          <label className="block space-y-1 text-sm font-bold">证据图片（选填，{photos.length}/5）
            <input type="file" multiple accept="image/*" disabled={busy || readingPhotos || photos.length === 5}
              className="block w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-xs disabled:opacity-50"
              onChange={async event => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                if (!files.length) return;
                if (files.length + photos.length > 5) { setPhotoError('最多上传 5 张图片。'); return; }
                setPhotoError('');
                setReadingPhotos(true);
                try {
                  const images = await Promise.all(files.map(compressImageToBase64));
                  if (images.some(image => !image.startsWith('data:image/jpeg;base64,') || image.length > 'data:image/jpeg;base64,'.length + 4 * Math.ceil(1024 ** 2 / 3))) {
                    throw Error('请使用有效且压缩后不超过 1 MB 的图片。');
                  }
                  setPhotos(previous => [...previous, ...images]);
                } catch (error) {
                  setPhotoError(error instanceof Error ? error.message : '图片读取失败，请检查文件格式。');
                } finally { setReadingPhotos(false); }
              }} />
          </label>
          {photos.length > 0 && <div className="flex flex-wrap gap-2">
            {photos.map((photo, index) => <div key={index} className="relative">
              <img src={photo} alt={`证据图 ${index + 1}`} className="h-14 w-14 rounded-lg object-cover" />
              <button type="button" disabled={busy || readingPhotos} aria-label={`移除证据图 ${index + 1}`}
                className="absolute right-0 top-0 rounded-full bg-m3-surface p-1"
                onClick={() => setPhotos(previous => previous.filter((_, position) => position !== index))}><X size={12}/></button>
            </div>)}
          </div>}
          {readingPhotos && <p role="status" className="text-xs text-m3-secondary">正在读取图片…</p>}
          {photoError && <p role="alert" className="text-xs text-m3-error">{photoError}</p>}
        </div>
        <ContributionFields value={contributionInput} onChange={setContributionInput} disabled={busy} />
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
