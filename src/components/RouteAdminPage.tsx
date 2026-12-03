import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, ClipboardCheck, History, LayoutDashboard, LockKeyhole, RefreshCw, Route, Search, ShieldCheck, UserRound, Users, X } from 'lucide-react';
import { routeEditFields, routeEditRequest, routeEditStates, type EditItem, type EditOrder, type RouteEditUser } from '../utils/routeEditClient';

type ManagedUser = { id: string; nickname: string; admin: boolean; cities: string[]; suspended: boolean; owner: boolean; createdAt?: string };
type Listing = {
  users: ManagedUser[];
  page: number;
  lastPage: number;
  matches: number;
  directory: boolean;
  summary: { total: number; reviewers: number; suspended: number; pending: number; waitingPublication: number };
};
const button = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 transition hover:border-teal-700 hover:text-teal-800 disabled:opacity-45';
const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-45';
const input = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus-visible:border-teal-700 focus-visible:ring-2 focus-visible:ring-teal-700/20';
const panel = 'rounded-xl border border-slate-200 bg-white';
function currentSection() {
  const match = /^\/admin\/(users|orders|history)(?:\/|$)/.exec(window.location.pathname);
  return match?.[1] ?? (window.location.hash === '#users' ? 'users' : 'overview');
}
const sectionTitles: Record<string, string> = { overview: '概览', users: '用户管理', orders: '工单管理', history: '变更记录' };
const label = (user: ManagedUser) => user.nickname || '未设置昵称';

function AdminOrders({ history, revision }: { history: boolean; revision: number }) {
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<EditOrder[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<EditOrder>();
  const [detail, setDetail] = useState<{ items: EditItem[]; total: number }>();
  const [detailOffset, setDetailOffset] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    const params = new URLSearchParams({ offset: String(offset) });
    if (city) params.set('city', city);
    if (state && !history) params.set('state', state);
    routeEditRequest<{ records?: EditOrder[]; orders?: EditOrder[]; cities?: string[]; hasMore?: boolean }>(
      (history ? '/history?' : '/admin/orders?') + params, undefined, controller.signal)
      .then(response => { setRows(response.records ?? response.orders ?? []); setCities(response.cities ?? []); setMore(Boolean(response.hasMore)); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [history, city, state, offset, revision]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    setDetail(undefined);
    routeEditRequest<{ items: EditItem[]; total: number }>(`/orders/${selected.id}?offset=${detailOffset}`, undefined, controller.signal)
      .then(setDetail).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [selected, detailOffset]);
  return <section className={panel}>
    <div className="flex flex-wrap gap-2 p-4">
      {history ? <select aria-label="筛选城市" className={input} value={city} onChange={event => { setSelected(undefined); setOffset(0); setCity(event.target.value); }}>
        <option value="">全部城市</option>{cities.map(value => <option key={value}>{value}</option>)}</select> :
        <select aria-label="筛选工单状态" className={input} value={state} onChange={event => {
          setSelected(undefined); setState(event.target.value); setOffset(0);
        }}><option value="">全部状态</option>{Object.entries(routeEditStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}
      {!history && <a href="/edit/?mode=review" className={button + ' ml-auto'}>打开审核地图 <ArrowUpRight size={15}/></a>}
    </div>
    {error && <p role="alert" className="p-4 text-sm text-red-800">{error}</p>}
    <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-left text-sm">
      <thead className="border-y border-slate-200 bg-slate-50 text-slate-600"><tr>
        {['城市', history ? '审核时间' : '更新时间', '方向', '状态', ''].map(title => <th key={title} className="px-4 py-3 font-semibold">{title}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map(row => <tr key={row.id}>
          <td className="px-4 py-3 font-semibold">{row.city}</td><td className="px-4 py-3">{new Date(row.updated).toLocaleString('zh-CN')}</td>
          <td className="px-4 py-3">{row.count ?? '—'}</td><td className="px-4 py-3">{routeEditStates[row.state]}</td>
          <td className="px-4 py-3"><button className="font-semibold text-teal-800 hover:underline" onClick={() => {
            setDetailOffset(0); setSelected(row);
          }}>查看详情</button></td>
        </tr>)}
        {!rows.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">
          {loading ? '正在读取…' : history ? '暂无变更记录。' : '没有匹配的工单。'}</td></tr>}
      </tbody>
    </table></div>
    {(offset > 0 || more) && <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
      <button className={button} disabled={loading || !offset} onClick={() => setOffset(offset - 50)}>上一页</button>
      <button className={button} disabled={loading || !more} onClick={() => setOffset(offset + 50)}>下一页</button>
    </div>}
    {selected && <div className="space-y-3 border-t border-slate-200 p-4">
      <div className="flex items-center justify-between"><h2 className="font-bold">{selected.city} · {routeEditStates[selected.state]}</h2>
        <button className={button} onClick={() => setSelected(undefined)}>关闭详情</button></div>
      {selected.reviewerName && <p className="text-sm">审核员：{selected.reviewerName}</p>}
      {selected.decision && <p className="whitespace-pre-wrap text-sm">审核意见：{selected.decision}</p>}
      {detail ? <><ul className="divide-y divide-slate-100">{detail.items.map(item => <li key={item.item_id} className="space-y-1 py-2 text-sm">
        <strong>{item.kind === 'new' ? '新增' : '修改'} · {item.name}</strong>
        {!!item.fields.length && <p className="text-slate-600">{item.fields.map(field => routeEditFields[field]).join('、')}</p>}
        {item.reason && <p className="whitespace-pre-wrap text-slate-600">{item.reason}</p>}
      </li>)}</ul>{detail.total > 100 && <div className="flex gap-2">
        <button className={button} disabled={!detailOffset} onClick={() => setDetailOffset(detailOffset - 100)}>上一组</button>
        <button className={button} disabled={detailOffset + 100 >= detail.total} onClick={() => setDetailOffset(detailOffset + 100)}>下一组</button>
      </div>}</> : !error && <p className="text-sm">正在读取工单详情…</p>}
    </div>}
  </section>;
}

function EditPermissions({ user, busy, error, onClose, onSave }: {
  user: ManagedUser; busy: boolean; error: string; onClose: () => void; onSave: (user: ManagedUser) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [admin, setAdmin] = useState(user.admin);
  const [suspended, setSuspended] = useState(user.suspended);
  const [cities, setCities] = useState(user.cities.join('、'));
  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    className="m-auto w-[min(92vw,30rem)] rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45"
    aria-labelledby="permissions-title">
    <form onSubmit={event => {
      event.preventDefault();
      onSave({ ...user, admin, suspended, cities: cities.split(/[、,，\n]+/).map(city => city.trim()).filter(Boolean) });
    }}>
      <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
        <div><h2 id="permissions-title" className="text-lg font-bold">编辑权限</h2>
          <p className="mt-1 break-all text-sm text-slate-600">{label(user)}</p></div>
        <button type="button" className={button} onClick={onClose} disabled={busy} aria-label="关闭"><X size={16} /></button>
      </header>
      <div className="space-y-5 p-5">
        <label className="flex items-center gap-2.5 text-sm font-semibold"><input type="checkbox" checked={admin} onChange={event => setAdmin(event.target.checked)} />管理员标签</label>
        <label className="block text-sm font-semibold" htmlFor="admin-cities">审核城市</label>
        <input id="admin-cities" className={input + ' -mt-3 block w-full'} value={cities} onChange={event => setCities(event.target.value)} placeholder="例如 上海、嘉兴" />
        <p className="-mt-3 text-sm text-slate-600">管理员标签和对应城市标签同时生效时，账号才可以审核该城市。</p>
        <label className="flex items-center gap-2.5 text-sm font-semibold"><input type="checkbox" checked={suspended}
          disabled={user.owner} onChange={event => setSuspended(event.target.checked)} />暂停线路编辑和审核</label>
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      </div>
      <footer className="flex justify-end gap-2 border-t border-slate-200 p-5">
        <button type="button" className={button} onClick={onClose} disabled={busy}>取消</button>
        <button className={primary} disabled={busy}>{busy ? '正在保存' : '保存权限'}</button>
      </footer>
    </form>
  </dialog>;
}

export function RouteAdminPage() {
  const [section, setSection] = useState(currentSection);
  const [account, setAccount] = useState<RouteEditUser>();
  const [accountLoading, setAccountLoading] = useState(true);
  const [key, setKey] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [criteria, setCriteria] = useState({ query: '', filter: '', page: 1 });
  const [listing, setListing] = useState<Listing>();
  const [editing, setEditing] = useState<ManagedUser>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const report = (failure: unknown) => setError(failure instanceof Error ? failure.message : '操作失败，请重试。');

  useEffect(() => {
    const update = () => setSection(currentSection());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<RouteEditUser>('/me', undefined, controller.signal)
      .then(setAccount).catch(failure => { if (!controller.signal.aborted) report(failure); })
      .finally(() => { if (!controller.signal.aborted) setAccountLoading(false); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!account?.adminUnlocked) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ q: criteria.query, filter: criteria.filter, page: String(criteria.page) });
    routeEditRequest<Listing>('/admin/users?' + params, undefined, controller.signal).then(setListing)
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure?.status === 403) {
          setAccount(current => current && { ...current, adminUnlocked: false });
          setListing(undefined);
        }
        report(failure);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [account?.adminUnlocked, criteria, revision]);

  async function unlock() {
    setBusy(true); setError('');
    try {
      await routeEditRequest('/admin/session', { method: 'POST', body: { key } });
      setKey('');
      setAccount(current => current && { ...current, adminUnlocked: true });
    } catch (failure) { report(failure); }
    finally { setBusy(false); }
  }
  async function save(user: ManagedUser) {
    setBusy(true); setError('');
    try {
      await routeEditRequest('/admin/users/' + encodeURIComponent(user.id), {
        method: 'PUT', body: { admin: user.admin, cities: user.cities, suspended: user.suspended },
      });
      setEditing(undefined);
      setMessage('权限已保存。');
      setRevision(value => value + 1);
    } catch (failure) { report(failure); }
    finally { setBusy(false); }
  }

  const totals = listing?.summary;
  const navClass = (active: boolean) => 'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold ' +
    (active ? 'bg-teal-50 text-teal-900 ring-1 ring-inset ring-teal-100' : 'text-slate-600 hover:bg-slate-100');
  return <div className="min-h-dvh bg-slate-100 text-slate-900 [font-family:system-ui,sans-serif]">
    <header className="flex h-14 items-center justify-between gap-3 bg-slate-950 px-4 text-white sm:px-6">
      <a href="/admin/" className="flex items-center gap-2.5 font-bold"><Route size={22} className="text-teal-300" />Busline <span className="ml-1 hidden border-l border-slate-700 pl-3 text-sm font-medium text-slate-300 sm:inline">管理台</span></a>
      <div className="flex items-center gap-4 text-sm"><a href="/" className="hidden items-center gap-1.5 text-slate-300 hover:text-white sm:flex">查看地图 <ArrowUpRight size={14}/></a>
        {account && <span className="flex items-center gap-1.5"><UserRound size={16} className="text-slate-400" />{account.nickname || '管理员'}</span>}</div>
    </header>
    <div className="mx-auto min-h-[calc(100dvh-3.5rem)] max-w-[1500px] md:grid md:grid-cols-[13rem_1fr]">
      <aside className="border-b border-slate-200 bg-white px-3 py-3 md:border-r md:border-b-0 md:py-5">
        <nav aria-label="管理菜单" className="flex flex-wrap gap-1 md:block md:space-y-1">
          <a className={navClass(section === 'overview')} aria-current={section === 'overview' ? 'page' : undefined} href="/admin/"><LayoutDashboard size={18}/>概览</a>
          <a className={navClass(section === 'users')} aria-current={section === 'users' ? 'page' : undefined} href="/admin/users/"><Users size={18}/>用户管理</a>
          <a className={navClass(section === 'orders')} aria-current={section === 'orders' ? 'page' : undefined} href="/admin/orders/"><ClipboardCheck size={18}/>工单管理</a>
          <a className={navClass(section === 'history')} aria-current={section === 'history' ? 'page' : undefined} href="/admin/history/"><History size={18}/>变更记录</a>
        </nav>
      </aside>
      <main className="min-w-0 space-y-5 px-4 py-5 sm:px-7 sm:py-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">{sectionTitles[section]}</h1>
          {account?.adminUnlocked && <button className={button} onClick={() => setRevision(value => value + 1)} disabled={loading}><RefreshCw size={15} className={loading ? 'animate-spin' : ''}/>刷新</button>}
        </div>
        {error && !editing && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
        {message && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">{message}</p>}
        {!account?.adminUnlocked ? <section className={panel + ' max-w-md p-6'}>
          <LockKeyhole size={21} className="mb-3 text-teal-800"/>
          <h2 className="text-lg font-bold">后台验证</h2>
          {accountLoading ? <p className="mt-2 text-sm text-slate-600">正在确认登录状态…</p>
            : !account ? <a href="/edit" className={button + ' mt-4'}><ArrowLeft size={16}/>前往登录</a>
              : !account.canManage ? <p className="mt-2 text-sm text-slate-600">此账号没有后台管理权限。</p>
                : <form className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); void unlock(); }}>
                  <label htmlFor="route-admin-key" className="text-sm font-semibold">管理员密钥</label>
                  <input id="route-admin-key" type="password" autoComplete="current-password" value={key} onChange={event => setKey(event.target.value)}
                    maxLength={256} className={input + ' block w-full'} required/>
                  <button className={primary} disabled={busy || !key}>进入后台</button>
                </form>}
        </section> : <>
          {listing && !listing.directory && <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">注册账号目录尚未接入，当前仅显示已有编辑记录的账号。</p>}
          {section === 'overview' && <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[
              { label: listing?.directory ? '注册账号' : '账号', value: totals?.total, icon: Users },
              { label: '可审核账号', value: totals?.reviewers, icon: ShieldCheck },
              { label: '待审核工单', value: totals?.pending, icon: ClipboardCheck },
              { label: '待发布工单', value: totals?.waitingPublication, icon: Route },
            ].map(item => <section className={panel + ' p-4 sm:p-5'} key={item.label}>
              <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-600"><item.icon size={16} className="text-teal-800"/>{item.label}</div>
              <strong className="text-3xl font-semibold tabular-nums">{item.value ?? '—'}</strong>
            </section>)}</div>
            <section className={panel + ' flex flex-wrap items-center justify-between gap-3 p-5'}>
              <div><h2 className="font-bold">用户与城市权限</h2><p className="mt-1 text-sm text-slate-600">为账号分配审核城市，或暂停线路编辑和审核。</p></div>
              <a href="/admin/users/" className={button}>管理用户 <ArrowUpRight size={15}/></a>
            </section>
          </>}
          {(section === 'orders' || section === 'history') && <AdminOrders history={section === 'history'} revision={revision} />}
          {section === 'users' && <section className={panel}>
            <form className="flex flex-wrap gap-2 p-4" onSubmit={event => {
              event.preventDefault(); setMessage(''); setCriteria({ query: query.trim(), filter, page: 1 });
            }}>
              <label className="relative min-w-[12rem] flex-1"><Search className="pointer-events-none absolute left-3 top-2.5 text-slate-400" size={17}/>
                <input aria-label="搜索用户" className={input + ' w-full pl-9'} placeholder="搜索昵称、账号 ID 或城市" value={query} onChange={event => setQuery(event.target.value)} /></label>
              <select aria-label="筛选账号" className={input} value={filter} onChange={event => {
                const value = event.target.value;
                setFilter(value); setCriteria({ query: query.trim(), filter: value, page: 1 });
              }}><option value="">全部账号</option><option value="reviewers">可审核</option><option value="suspended">已暂停</option></select>
              <button className={primary}>搜索</button>
            </form>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-left text-sm">
                <thead className="border-y border-slate-200 bg-slate-50 text-slate-600"><tr>
                  {['用户', '角色', '审核城市', '状态', '操作'].map(title => <th key={title} scope="col" className="px-4 py-3 font-semibold">{title}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {listing?.users.map(user => <tr key={user.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3"><strong className="font-semibold">{label(user)}</strong><span className="mt-0.5 block font-mono text-xs text-slate-500">{user.id}</span></td>
                    <td className="whitespace-nowrap px-4 py-3">{[user.owner && '后台管理员', user.admin && '审核管理员'].filter(Boolean).join('、') || '普通用户'}</td>
                    <td className="max-w-72 px-4 py-3"><div className="flex flex-wrap gap-1">{user.cities.length ? user.cities.map(city => <span key={city} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{city}</span>) : '—'}</div></td>
                    <td className="whitespace-nowrap px-4 py-3"><span className={user.suspended ? 'text-amber-800' : 'text-teal-800'}>{user.suspended ? '已暂停' : '正常'}</span></td>
                    <td className="px-4 py-3"><button className="whitespace-nowrap font-semibold text-teal-800 hover:underline" onClick={() => {
                      setMessage(''); setError(''); setEditing(user);
                    }}>编辑权限</button></td>
                  </tr>)}
                  {!listing?.users.length && <tr><td colSpan={5} className="px-4 py-12 text-center text-slate-500">{loading ? '正在读取账号…' : listing ? '没有找到匹配的账号。' : error ? '无法读取账号列表。' : '正在准备账号列表…'}</td></tr>}
                </tbody>
              </table>
            </div>
            {listing && <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
              <span>{listing.matches} 个账号{listing.matches !== totals?.total ? `，共 ${totals?.total} 个` : ''}</span>
              <div className="flex items-center gap-2"><button className={button} aria-label="上一页" disabled={loading || listing.page <= 1}
                onClick={() => setCriteria(current => ({ ...current, page: listing.page - 1 }))}><ChevronLeft size={15}/></button>
                <span className="tabular-nums">{listing.page} / {listing.lastPage}</span>
                <button className={button} aria-label="下一页" disabled={loading || listing.page >= listing.lastPage}
                  onClick={() => setCriteria(current => ({ ...current, page: listing.page + 1 }))}><ChevronRight size={15}/></button></div>
            </footer>}
          </section>}
        </>}
      </main>
    </div>
    {editing && <EditPermissions user={editing} busy={busy} error={error} onClose={() => { setEditing(undefined); setError(''); }} onSave={updated => void save(updated)} />}
  </div>;
}
