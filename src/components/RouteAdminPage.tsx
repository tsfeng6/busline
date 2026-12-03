import { useEffect, useState } from 'react';
import { routeEditRequest, type RouteEditUser } from '../utils/routeEditClient';

type ManagedUser = { id: string; nickname: string; admin: boolean; cities: string[]; suspended: boolean };
const button = 'rounded-xl bg-m3-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
const control = 'rounded-xl border border-m3-outline-variant px-3 py-2 text-sm';

function UserTags({ user, onSave }: { user: ManagedUser; onSave: (user: ManagedUser) => void }) {
  const [admin, setAdmin] = useState(user.admin);
  const [cities, setCities] = useState(user.cities.join('、'));
  const [suspended, setSuspended] = useState(user.suspended);
  return <form className="space-y-2 rounded-xl border border-m3-outline-variant p-3" onSubmit={event => {
    event.preventDefault();
    onSave({ ...user, admin, cities: cities.split(/[、,，\n]+/).map(city => city.trim()).filter(Boolean), suspended });
  }}>
    <strong>{user.nickname || '用户'}</strong><p className="break-all text-xs">{user.id}</p>
    <label className="mr-5 text-sm"><input type="checkbox" checked={admin} onChange={event => setAdmin(event.target.checked)} /> 管理员标签</label>
    <label className="text-sm"><input type="checkbox" checked={suspended} onChange={event => setSuspended(event.target.checked)} /> 暂停线路编辑及审核</label>
    <label className="block text-sm">城市标签
      <input className={control + ' mt-1 block w-full'} value={cities} onChange={event => setCities(event.target.value)} placeholder="用顿号分隔，例如 上海、嘉兴" />
    </label>
    <button className={button}>保存标签</button>
  </form>;
}

export function RouteAdminPage() {
  const [account, setAccount] = useState<RouteEditUser>();
  const [key, setKey] = useState('');
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const report = (error: unknown) => setMessage(error instanceof Error ? error.message : '操作失败。');
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<RouteEditUser>('/me', undefined, controller.signal).then(setAccount)
      .catch(error => { if (!controller.signal.aborted) report(error); });
    return () => controller.abort();
  }, []);
  async function search() {
    try { setUsers((await routeEditRequest<{ users: ManagedUser[] }>('/admin/users?q=' + encodeURIComponent(query))).users); }
    catch (error) { report(error); }
  }
  async function unlock() {
    setBusy(true); setMessage('');
    try {
      await routeEditRequest('/admin/session', { method: 'POST', body: { key } });
      setKey('');
      setAccount(await routeEditRequest<RouteEditUser>('/me'));
      await search();
    } catch (error) { report(error); }
    finally { setBusy(false); }
  }
  async function save(user: ManagedUser) {
    try {
      await routeEditRequest('/admin/users/' + encodeURIComponent(user.id), { method: 'PUT', body: user });
      setMessage('标签已保存。');
    } catch (error) { report(error); }
  }
  return <main className="mx-auto max-w-2xl space-y-4 p-6">
    <header className="flex justify-between"><h1 className="text-xl font-black">后台管理</h1><a className="text-m3-primary" href="/edit">绘制线路图</a></header>
    {message && <p role="status">{message}</p>}
    {account && !account.canManage && <p>该账号没有后台管理权限。</p>}
    {account?.canManage && !account.adminUnlocked && <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void unlock(); }}>
      <input className={control + ' flex-1'} type="password" aria-label="管理员密钥" placeholder="管理员密钥" value={key}
        maxLength={256} onChange={event => setKey(event.target.value)} />
      <button className={button} disabled={busy || !key}>进入后台</button>
    </form>}
    {account?.adminUnlocked && <>
      <p className="text-sm">同时拥有管理员标签和城市标签的用户才能审核该城市。</p>
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void search(); }}>
        <input className={control + ' flex-1'} value={query} onChange={event => setQuery(event.target.value)} placeholder="用户昵称或账号 ID" aria-label="搜索用户" />
        <button className={button}>查找</button>
      </form>
      {users.map(user => <UserTags key={user.id} user={user} onSave={saved => void save(saved)} />)}
    </>}
  </main>;
}
