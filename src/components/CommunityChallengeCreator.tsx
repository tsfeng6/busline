import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, Plus, Send, Sparkles, Trash2, XCircle } from 'lucide-react';
import { PROVINCE_CITIES } from '../data/provinceCities';
import type { PublishedCity } from '../utils/localTransit';
import { validScope } from '../utils/challengeScope';
import {
  challengeCities,
  challengeNames as gameNames,
  challengeProvinceLabel,
  challengeProvinces,
  dateText,
  freshDesign,
  modes,
  names,
  validChallenge,
  type Challenge,
  type CommunitySubmission,
  type Design,
} from '../utils/provinceChallenge';
import { routeEditRequest } from '../utils/routeEditClient';
import { ChallengeRegionMap } from './ChallengeRegionMap';
import { ChallengeScope } from './admin/ChallengeScope';

const PRESET_COLORS: { label: string; colors: Design['colors'] }[] = [
  { label: '深海蓝', colors: ['#2666ad', '#143766'] },
  { label: '松石绿', colors: ['#078579', '#063c48'] },
  { label: '暮霞橙', colors: ['#dd6c2b', '#85273a'] },
  { label: '黛紫灰', colors: ['#6b4f8c', '#3c2b54'] },
  { label: '绛红棕', colors: ['#a64b3c', '#5e231b'] },
];

function makeInitialDraft(): Challenge {
  const now = Date.now();
  return {
    id: 'community-draft',
    name: '',
    type: 'province',
    province: '北京市',
    provinces: ['北京市'],
    modes: ['line', 'station'],
    labels: ['社区挑战'],
    permanent: true,
    start: now,
    end: now + 3650 * 86400000,
    ended: false,
    design: freshDesign(),
  };
}

type Props = {
  catalog: PublishedCity[];
  onBack: () => void;
};

export function CommunityChallengeCreator({ catalog, onBack }: Props) {
  const [tab, setTab] = useState<'create' | 'mine'>('create');
  const [draft, setDraft] = useState<Challenge>(makeInitialDraft);
  const [submissions, setSubmissions] = useState<CommunitySubmission[]>([]);
  const [loadingMine, setLoadingMine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadMine() {
    setLoadingMine(true);
    try {
      const res = await routeEditRequest<{ submissions: CommunitySubmission[] }>('/challenges/community/mine');
      setSubmissions(res.submissions);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingMine(false);
    }
  }

  useEffect(() => {
    void loadMine();
  }, []);

  const d = draft.design!;
  const provinces = challengeProvinces(draft);
  const patchDesign = (fields: Partial<Design>) => setDraft((prev) => ({ ...prev, design: { ...prev.design!, ...fields } }));

  function toggleProvince(p: string) {
    const exists = provinces.includes(p);
    if (exists && provinces.length <= 1) return;
    const next = exists ? provinces.filter((x) => x !== p) : [...provinces, p];
    setDraft((prev) => ({
      ...prev,
      province: next[0],
      provinces: next,
      design: prev.design ? { ...prev.design, scope: undefined } : prev.design,
    }));
  }

  function toggleMode(m: (typeof modes)[number]) {
    const exists = draft.modes.includes(m);
    if (exists && draft.modes.length <= 1) return;
    const next = exists ? draft.modes.filter((x) => x !== m) : [...draft.modes, m];
    setDraft((prev) => ({ ...prev, modes: next }));
  }

  async function submit() {
    setError('');
    setNotice('');
    const now = Date.now();
    const candidate: Challenge = {
      ...draft,
      name: draft.name.trim(),
      labels: ['社区挑战'],
      permanent: true,
      start: now,
      end: now + 3650 * 86400000,
    };
    if (d.scope && !validScope(d.scope, challengeCities({ ...candidate, design: undefined }))) {
      setError('请检查题库范围、线路特征或上下限设置。');
      return;
    }
    if (!validChallenge(candidate)) {
      setError('请填写 1 至 48 字的挑战名称，并检查地区、模式和时长设置。');
      return;
    }
    setBusy(true);
    try {
      await routeEditRequest('/challenges/community/submit', {
        method: 'POST',
        body: { config: candidate },
      });
      setDraft(makeInitialDraft());
      setNotice('已提交社区挑战！管理员审核通过后将发布至「社区挑战」分区。');
      setTab('mine');
      await loadMine();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(id: string) {
    if (!confirm('确认撤回该待审核投稿？')) return;
    setBusy(true);
    setError('');
    try {
      await routeEditRequest('/challenges/community/' + id, { method: 'DELETE' });
      setSubmissions((prev) => prev.filter((s) => s.id !== id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const pendingCount = submissions.filter((s) => s.status === 'pending').length;

  return (
    <div className="overflow-clip rounded-[30px] bg-[linear-gradient(118deg,#deecfb,#f8fbff_57%,#f4f8fd)] shadow-[0_24px_60px_-28px_rgba(22,39,67,0.22)] text-[#162743]">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white/55 px-5 py-3.5 backdrop-blur-xl sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3.5 py-1.5 text-xs font-bold text-[#162743] transition hover:text-[#2b5fa3]"
          >
            <ArrowLeft size={14} />
            返回大厅
          </button>
          <h2 className="truncate text-lg font-black tracking-tight sm:text-xl">发起社区挑战</h2>
        </div>

        <div className="inline-flex rounded-full bg-[#204f82]/[.07] p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => { setTab('create'); setError(''); }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition ${
              tab === 'create' ? 'bg-white text-[#162743] shadow-xs' : 'text-slate-600 hover:text-[#162743]'
            }`}
          >
            <Plus size={13} />
            创建挑战
          </button>
          <button
            type="button"
            onClick={() => { setTab('mine'); setError(''); void loadMine(); }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition ${
              tab === 'mine' ? 'bg-white text-[#162743] shadow-xs' : 'text-slate-600 hover:text-[#162743]'
            }`}
          >
            <Clock size={13} />
            我的投稿{pendingCount > 0 ? ` (${pendingCount})` : ''}
          </button>
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        {notice && (
          <p role="status" className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-bold text-emerald-800">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-2xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-bold text-red-700">
            {error}
          </p>
        )}

        {tab === 'create' ? (
          <div className="grid gap-6 lg:grid-cols-[minmax(260px,340px)_1fr]">
            {/* Left: Live map preview + rules hint */}
            <div className="space-y-4">
              <div className="overflow-hidden rounded-3xl bg-white/80 p-3 shadow-xs border border-white/70">
                <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl">
                  <ChallengeRegionMap
                    provinces={provinces}
                    catalog={catalog}
                    allowedCities={d.scope ? challengeCities(draft) : undefined}
                    excluded={[]}
                    variant="detail"
                    open
                    districts={d.scope?.districts}
                  />
                </div>
                <div className="mt-3 px-1 space-y-1">
                  <div className="text-sm font-black truncate">{draft.name.trim() || '未命名社区挑战'}</div>
                  <div className="text-xs text-slate-500">
                    {challengeProvinceLabel(draft)} · {names(draft)}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-blue-50/70 border border-blue-200/60 p-3.5 text-xs leading-relaxed text-slate-700 space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-[#204f82]">
                  <Sparkles size={13} />
                  社区挑战发布说明
                </div>
                <p>· 社区挑战不可设定起止/截止日期，默认长期开放。</p>
                <p>· 提交后需经管理员审核，通过后将展示在「社区挑战」分区。</p>
                <p>· 每位玩家同时最多保留 5 个待审核投稿。</p>
              </div>
            </div>

            {/* Right: Configuration form */}
            <div className="space-y-5 rounded-3xl bg-white/85 p-5 shadow-xs border border-white/80">
              <label className="grid gap-1.5 text-xs font-bold text-slate-700">
                挑战名称（1–48 字）
                <input
                  type="text"
                  maxLength={48}
                  placeholder="例如：长三角郊区环线大挑战"
                  value={draft.name}
                  onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#162743] outline-none focus:border-[#2b5fa3]"
                />
              </label>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">游戏模式（至少选 1 项）</div>
                <div className="flex flex-wrap gap-2">
                  {modes.map((m) => {
                    const active = draft.modes.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleMode(m)}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                          active
                            ? 'bg-[#2b5fa3] text-white shadow-xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-[#2b5fa3]'
                        }`}
                      >
                        {gameNames[m]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">覆盖省份（已选 {provinces.length} 个）</span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto rounded-2xl bg-slate-50/90 p-2.5 border border-slate-200/70">
                  {Object.keys(PROVINCE_CITIES).map((p) => {
                    const active = provinces.includes(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => toggleProvince(p)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                          active ? 'bg-[#2b5fa3] text-white' : 'bg-white text-slate-600 hover:bg-blue-50'
                        }`}
                      >
                        {p.replace(/(?:省|市|自治区|壮族自治区|回族自治区|维吾尔自治区|特别行政区)$/, '')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="grid gap-1 text-xs font-bold text-slate-700">
                  单局总时长（分钟）
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={d.minutes}
                    onChange={(e) => patchDesign({ minutes: Math.max(1, Math.min(180, Number(e.target.value) || 30)) })}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold outline-none focus:border-[#2b5fa3]"
                  />
                </label>
                <label className="grid gap-1 text-xs font-bold text-slate-700">
                  每题限时（秒）
                  <input
                    type="number"
                    min={10}
                    max={1800}
                    value={d.seconds}
                    onChange={(e) => patchDesign({ seconds: Math.max(10, Math.min(1800, Number(e.target.value) || 300)) })}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold outline-none focus:border-[#2b5fa3]"
                  />
                </label>
                <label className="grid gap-1 text-xs font-bold text-slate-700">
                  总题数上限（0 不限）
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={d.limit || ''}
                    placeholder="不限"
                    onChange={(e) => patchDesign({ limit: Math.max(0, Math.min(200, Number(e.target.value) || 0)) })}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold outline-none focus:border-[#2b5fa3]"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">卡片主题色</div>
                <div className="flex flex-wrap gap-2">
                  {PRESET_COLORS.map((preset) => {
                    const selected = d.colors.join() === preset.colors.join();
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => patchDesign({ colors: preset.colors })}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold border transition ${
                          selected ? 'border-[#162743] bg-slate-100' : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full"
                          style={{ background: `linear-gradient(135deg,${preset.colors[0]},${preset.colors[1]})` }}
                        />
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <details className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                <summary className="cursor-pointer text-xs font-bold text-[#204f82]">
                  高级：精细题库范围（限定城市、区县、线路前缀或长度）
                </summary>
                <div className="mt-3">
                  <ChallengeScope
                    draft={draft}
                    locked={false}
                    change={(scope) => patchDesign({ scope })}
                  />
                </div>
              </details>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onBack}
                  className="rounded-2xl bg-slate-100 px-5 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-200"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={busy || !draft.name.trim()}
                  onClick={submit}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#2b5fa3] px-6 py-2.5 text-xs font-black text-white shadow-sm hover:bg-[#234f89] disabled:opacity-50"
                >
                  <Send size={14} />
                  {busy ? '提交中…' : '提交管理员审核'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {loadingMine && !submissions.length && (
              <p className="py-10 text-center text-sm text-slate-500">正在读取我的投稿…</p>
            )}
            {!loadingMine && !submissions.length && (
              <div className="rounded-3xl bg-white/80 py-12 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-500">你还没有提交过社区挑战</p>
                <button
                  type="button"
                  onClick={() => setTab('create')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2b5fa3] px-5 py-2 text-xs font-bold text-white"
                >
                  <Plus size={14} />
                  去创建第一个
                </button>
              </div>
            )}
            {submissions.map((sub) => (
              <div
                key={sub.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white/85 p-4 border border-white/80 shadow-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm font-black">{sub.config.name}</strong>
                    {sub.status === 'pending' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                        <Clock size={11} />
                        待审核
                      </span>
                    )}
                    {sub.status === 'approved' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        <CheckCircle2 size={11} />
                        已通过并发布
                      </span>
                    )}
                    {sub.status === 'rejected' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                        <XCircle size={11} />
                        已驳回
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    {challengeProvinceLabel(sub.config)} · {names(sub.config)}
                  </p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    提交于 {dateText(sub.createdAt)}
                    {sub.reviewNote ? ` · 审核备注：${sub.reviewNote}` : ''}
                  </p>
                </div>
                {sub.status === 'pending' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void withdraw(sub.id)}
                    className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 size={13} />
                    撤回
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
