import { STOP_TYPES, STOP_TYPE_LABELS } from '../../utils/cityDatasetV2';
import { stopTagKey, type StopTags } from '../../utils/stopTags';
import { useEffect, useRef, useState } from 'react';
import { PencilLine, X } from 'lucide-react';
import type { StationToRename } from '../../utils/stationRename';
import { compressImageToBase64 } from '../../utils/compressImageToBase64';
import { routeEditRequest } from '../../utils/routeEditClient';

import type { StationDraft } from '../editor/workspaceSubmission';

type Preview = { tags?: StopTags; mixed?: boolean; version: string; cities: { city: string; directions: number }[] };

export function StationRenameDialog({ station, draft, onClose, onSave }: {
  station: StationToRename; draft?: StationDraft; onClose: () => void; onSave: (draft: StationDraft) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const originalName = station.name.replace(/[（(]公交(?:车)?站[）)]$/, '').trim();
  const [name, setName] = useState(draft?.newName || originalName);
  const [preview, setPreview] = useState<Preview>();
  const [choice, setChoice] = useState<StopTags | undefined>(draft?.tags);
  const selected = choice ?? preview?.tags;
  const type = selected ? selected.stopType ?? 'standard' : undefined;
  const changed = Boolean(choice && (preview?.mixed || stopTagKey(choice) !== stopTagKey(preview?.tags ?? {})));
  const [reason, setReason] = useState(draft?.reason ?? '');
  const [photos, setPhotos] = useState<string[]>(draft?.photos ?? []);
  const [readingPhotos, setReadingPhotos] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [error, setError] = useState('');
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

  const canSubmit = Boolean(preview && name.trim() && (name.trim() !== originalName || changed) && reason.trim() && !readingPhotos);

  function save() {
    if (!preview || !canSubmit) return;
    onSave({ localId: draft?.localId ?? crypto.randomUUID(), station, tags: changed ? choice : undefined, newName: name.trim(), reason: reason.trim(),
      photos, cities: preview.cities, completedCities: draft?.completedCities });
  }

  const partiallySubmitted = Boolean(draft?.completedCities?.length);
  const directions = preview?.cities.reduce((count, item) => count + item.directions, 0);
  return <dialog ref={dialog} aria-labelledby="station-rename-title"
    onCancel={event => { event.preventDefault(); onClose(); }}
    className="workspace-dialog editor-dialog m-auto max-h-[90dvh] max-w-[min(92vw,30rem)] overflow-y-auto">
    <form onSubmit={event => { event.preventDefault(); save(); }}>
      <header className="editor-dialog-heading">
        <h2 id="station-rename-title" className="flex items-center gap-2 text-base font-extrabold"><PencilLine size={17} />修改站点</h2>
        <button type="button" aria-label="关闭" onClick={onClose}
          className="workspace-control grid h-9 w-9 place-items-center rounded-xl bg-m3-surface-container text-m3-primary disabled:opacity-50"><X size={17} /></button>
      </header>
      <div className="space-y-3 p-4 sm:p-5">
        <label className="block space-y-1 text-sm font-bold">站名
          <input type="text" required maxLength={100} value={name} disabled={partiallySubmitted} onChange={event => setName(event.target.value)}
            className="block w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm" />
        </label>
        <fieldset disabled={partiallySubmitted || !preview} className="space-y-2">
          <legend className="text-sm font-bold">站点类型</legend>
          <div className="grid grid-cols-3 gap-2">
            {STOP_TYPES.map(value => <button key={value} type="button" aria-pressed={type === value}
              onClick={() => setChoice({ stopType: value, timedNote: value === 'timed' ? selected?.timedNote : undefined })}
              className={`rounded-xl border px-2 py-2 text-sm font-bold ${type === value
                ? 'bg-m3-primary text-white border-m3-primary' : 'border-m3-outline-variant'}`}>
              {STOP_TYPE_LABELS[value]}
            </button>)}
          </div>
          {type === 'timed' && <input aria-label="限时停靠说明" maxLength={60} placeholder="限时停靠说明（选填）"
            className="w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm"
            value={selected?.timedNote ?? ''} onChange={e => setChoice({ stopType: 'timed', timedNote: e.target.value })} />}
          {preview?.mixed && <p className="text-xs text-m3-secondary">各方向的类型或说明不同。选择后统一应用，不选则保留原值。
            {choice && <button type="button" className="text-m3-primary" onClick={() => setChoice(undefined)}>保留原值</button>}</p>}
          {changed && <p className="text-xs text-m3-secondary">将同步修改所有匹配方向。仅修改一条线路时，请在线路编辑器中操作。</p>}
        </fieldset>
        <label className="block space-y-1 text-sm font-bold">修改理由
          <textarea required maxLength={2000} rows={3} value={reason} disabled={partiallySubmitted} onChange={event => setReason(event.target.value)}
            placeholder="说明修改站名或类型的原因"
            className="block w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm" />
        </label>
        <div className="space-y-2">
          <label className="block space-y-1 text-sm font-bold">证据图片（选填，{photos.length}/5）
            <input type="file" multiple accept="image/*" disabled={partiallySubmitted || readingPhotos || photos.length === 5}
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
              <button type="button" disabled={partiallySubmitted || readingPhotos} aria-label={`移除证据图 ${index + 1}`}
                className="absolute right-0 top-0 rounded-full bg-m3-surface p-1"
                onClick={() => setPhotos(previous => previous.filter((_, position) => position !== index))}><X size={12}/></button>
            </div>)}
          </div>}
          {readingPhotos && <p role="status" className="text-xs text-m3-secondary">正在读取图片…</p>}
          {photoError && <p role="alert" className="text-xs text-m3-error">{photoError}</p>}
        </div>
        {preview && <p className="text-sm text-m3-secondary">「{station.name}」涉及 {directions} 个线路方向
          {preview.cities.length > 1 && `，分布在 ${preview.cities.length} 个城市`}。审核通过并发布后更新站点。</p>}
        {!preview && !error && <p role="status" className="text-sm text-m3-secondary">正在核对途经线路…</p>}
        {error && <p role="alert" className="text-sm text-m3-error">{error}</p>}
        <div className="flex justify-end gap-2">
          {!preview && error && <button type="button" className="workspace-control rounded-xl bg-m3-surface-container px-3 py-2 text-sm font-bold"
            onClick={() => { setError(''); setAttempt(value => value + 1); }}>重新核对</button>}
          <button type="submit" disabled={!canSubmit}
            className="workspace-control rounded-xl bg-m3-primary px-4 py-2 text-sm font-bold text-m3-on-primary disabled:opacity-45">
            {draft ? '保存修改' : '加入工作区'}
          </button>
        </div>
      </div>
    </form>
  </dialog>;
}
