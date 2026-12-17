import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { avatarInitials } from '../utils/avatarInitials';
import { routeEditRequest } from '../utils/routeEditClient';

export type ContributorRole = 'author' | 'reviewer';
export type PublicContributor = { id: string; name: string; avatarUrl?: string; roles?: ContributorRole[] };
const roleLabels: Record<ContributorRole, string> = { author: '线路贡献', reviewer: '审核贡献' };

export function ContributorAvatar({ person, className }: { person: PublicContributor; className: string }) {
  const [failed, setFailed] = useState(false);
  return <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-m3-primary text-xs font-black text-white ${className}`}>
    {person.avatarUrl && !failed
      ? <img src={person.avatarUrl} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)}
          className="h-full w-full object-cover" />
      : <span aria-hidden="true">{avatarInitials(person.name)}</span>}
  </span>;
}

type ContributorProfile = PublicContributor & { cities: { city: string; count: number; roles?: ContributorRole[] }[] };

export function ContributorProfileDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const [profile, setProfile] = useState<ContributorProfile>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<ContributorProfile>('/public-contributors/' + encodeURIComponent(id), undefined, controller.signal)
      .then(person => { if (!controller.signal.aborted) setProfile(person); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [id]);
  const count = profile?.cities.reduce((total, city) => total + city.count, 0);
  return <dialog ref={dialog} aria-labelledby="contributor-profile-title"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    className="workspace-dialog contributor-dialog fixed bottom-auto left-auto right-4 top-4 m-0 max-h-[calc(100dvh-2rem)] w-[348px] max-w-[calc(100vw-2rem)] overflow-auto overscroll-contain rounded-2xl border border-m3-outline-variant/65 bg-m3-surface p-0 text-m3-on-surface shadow-xl md:top-[74px] md:max-h-[calc(100dvh-90px)]">
    <div>
      <header className="sticky top-0 flex items-center gap-3 border-b border-m3-outline-variant/60 bg-morandi-50 p-4 text-m3-on-surface">
        {profile && <ContributorAvatar person={profile} className="h-12 w-12 ring-2 ring-white/85" />}
        <h2 id="contributor-profile-title" className="min-w-0 flex-1 break-words text-base font-black">
          {profile?.name || '个人主页'}
        </h2>
        <button type="button" aria-label="关闭个人主页" onClick={onClose} autoFocus
          className="workspace-control grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-m3-outline-variant/60 bg-white text-m3-secondary hover:bg-m3-primary-container">
          <X size={17} />
        </button>
      </header>
      <div className="space-y-3 p-3.5">
        {error ? <p role="alert" className="text-sm">{error}</p> : !profile ? <p role="status" className="text-sm">正在加载个人主页…</p> : <>
          {!!profile.roles?.length && <div className="flex flex-wrap gap-1.5">
            {profile.roles.map(role => <span key={role}
              className="rounded-full bg-m3-primary-container px-2 py-0.5 text-xs font-bold text-m3-on-primary-container">
              {roleLabels[role]}
            </span>)}
          </div>}
          <div className="grid grid-cols-2 gap-2">
            {[[count, '参与更动'], [profile.cities.length, '贡献城市']].map(([value, label]) =>
              <div key={label} className="rounded-xl border border-m3-outline-variant/45 bg-m3-surface-container-low p-2.5 text-center">
                <p className="text-lg font-black tabular-nums">{value}</p>
                <p className="text-xs font-semibold text-slate-500">{label}</p>
              </div>)}
          </div>
          <section className="rounded-xl border border-m3-outline-variant/45 bg-m3-surface-container-low px-3 py-2">
            <h3 className="text-sm font-bold text-m3-secondary">各城市贡献记录</h3>
            <ul className="divide-y divide-m3-outline-variant/50">
              {profile.cities.map(entry => <li key={entry.city} className="flex justify-between gap-2 py-2 text-sm tabular-nums">
                <span>{entry.city}</span><span>{entry.count} 次</span>
              </li>)}
            </ul>
          </section>
        </>}
      </div>
    </div>
  </dialog>;
}
