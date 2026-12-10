import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { routeEditRequest } from '../utils/routeEditClient';

export type PublicContributor = { id: string; name: string; avatarUrl?: string };

export function ContributorAvatar({ person, className }: { person: PublicContributor; className: string }) {
  const [failed, setFailed] = useState(false);
  return <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-m3-primary-container text-m3-primary ${className}`}>
    {person.avatarUrl && !failed
      ? <img src={person.avatarUrl} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)}
          className="h-full w-full object-cover" />
      : <UserRound size={19} aria-hidden="true" />}
  </span>;
}

type ContributorProfile = PublicContributor & { cities: { city: string; count: number }[] };

export function PublicContributorPage({ id }: { id: string }) {
  const [profile, setProfile] = useState<ContributorProfile>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<ContributorProfile>('/public-contributors/' + encodeURIComponent(id), undefined, controller.signal)
      .then(person => { if (!controller.signal.aborted) setProfile(person); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [id]);
  return <main className="h-dvh overflow-auto bg-m3-background p-4 text-m3-on-surface sm:p-8">
    <div className="mx-auto max-w-xl space-y-4">
      <a href="/" className="text-sm font-semibold text-m3-primary">返回地图</a>
      <section className="rounded-3xl border border-m3-outline-variant bg-m3-surface p-5 shadow-sm sm:p-7">
        {error ? <p role="alert">{error}</p> : !profile ? <p role="status">正在加载个人主页…</p> : <>
          <div className="flex items-center gap-4">
            <ContributorAvatar person={profile} className="h-16 w-16" />
            <h1 className="break-words text-2xl font-black">{profile.name}</h1>
          </div>
          <h2 className="mb-2 mt-6 text-sm font-bold text-m3-secondary">参与发布的更动</h2>
          <ul className="divide-y divide-m3-outline-variant/50">
            {profile.cities.map(entry => <li key={entry.city} className="flex justify-between py-2 text-sm">
              <span>{entry.city}</span><span>{entry.count} 次</span>
            </li>)}
          </ul>
        </>}
      </section>
    </div>
  </main>;
}
