import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Info, LogOut, SlidersHorizontal, UserRound, X } from 'lucide-react';
import { compressAvatar, deleteGameAccount, endGameSession, gameAccountGateway as gateway, passwordLogin, updateGameProfile, type GameAccount } from '../utils/gameAccount';
type AccountTab = 'profile' | 'general' | 'about';
const avatarInitials = (name: string) => { const value = name.trim() || '人'; return /^[A-Za-z]/.test(value) ? (value.match(/[A-Za-z]/g)?.join('').slice(0, 2).toUpperCase() || '人') : value.slice(0, 1); };

function Avatar({ name, image, className = '' }: { name: string; image?: string; className?: string }) {
  return <div className={`overflow-hidden rounded-full bg-m3-primary text-white shadow-sm ${className}`}>{image ? <img src={image} alt="用户头像" className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center font-black">{avatarInitials(name)}</span>}</div>;
}

export function getWechatRegistrationToken() {
  const query = new URLSearchParams(window.location.search), fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return (query.get('wechat') === 'register' ? query.get('token') : fragment.get('wechat') === 'register' ? fragment.get('token') : '') || '';
}

function rememberEditorLocation() {
  if (!/^\/edit(?:\/index\.html|\/)?$/.test(window.location.pathname)) return;
  try { sessionStorage.setItem('busline_after_wechat_edit', '/edit/' + window.location.search); } catch { /* Session storage is optional. */ }
}

type AccountCardProps = {
  account: GameAccount | null;
  accessToken: string;
  authLoading: boolean;
  hideTrigger?: boolean;
  triggerClassName?: string;
  profileOnly?: boolean;
  open: boolean;
  tab: AccountTab;
  onTabChange: (tab: AccountTab) => void;
  onOpen: () => void;
  onClose: () => void;
  onSignedIn: (account: GameAccount, accessToken: string) => void;
  onLogout: () => void;
  children: ReactNode;
};

export function WechatAccountLink({ account, accessToken, authLoading, hideTrigger, triggerClassName = '', profileOnly, open, tab, onTabChange, onOpen, onClose, onSignedIn, onLogout, children }: AccountCardProps) {
  const registrationToken = getWechatRegistrationToken();
  const [mode, setMode] = useState<'qr' | 'password' | 'register'>(registrationToken ? 'register' : 'qr');
  const [message, setMessage] = useState(''), [name, setName] = useState(''), [avatar, setAvatar] = useState<File | null>(null), [avatarPreview, setAvatarPreview] = useState('');
  const [accountName, setAccountName] = useState(''), [password, setPassword] = useState(''), [confirmPassword, setConfirmPassword] = useState(''), [loginCode, setLoginCode] = useState('');
  const [busy, setBusy] = useState<'save' | 'register' | 'login' | 'logout' | 'delete' | null>(null), [deleteConfirm, setDeleteConfirm] = useState(false);
  const avatarInput = useRef<HTMLInputElement>(null);
  const close = () => {
    if (busy) return;
    onClose();
    setMessage('');
    setDeleteConfirm(false);
  };
  const chooseAvatar = (file?: File | null) => { if (!file) return; if (!file.type.startsWith('image/')) { setMessage('请选择图片文件。'); return; } setAvatar(file); setAvatarPreview(URL.createObjectURL(file)); setMessage(''); };
  useEffect(() => () => { if (avatarPreview) URL.revokeObjectURL(avatarPreview); }, [avatarPreview]);
  useEffect(() => { if (!registrationToken) return; void fetch(`${gateway}/wechat/registration?token=${encodeURIComponent(registrationToken)}`, { credentials: 'include' }).then(async response => { const body = await response.json(); if (!response.ok) throw Error(body.error); setName(body.nickname || '巴士玩家'); }).catch((error: any) => setMessage(error.message || '注册链接无效或已过期。')); }, [registrationToken]);

  const save = async () => { try { setBusy('save'); setMessage(avatar ? '正在上传头像并保存资料…' : '正在保存资料…'); const result = await updateGameProfile(name || account!.displayName, avatar || undefined, accessToken); onSignedIn(result.account, accessToken); setAvatar(null); setAvatarPreview(''); setMessage('资料已保存。'); } catch (error: any) { setMessage(error.message || '保存失败。'); } finally { setBusy(null); } };
  const loginWithPassword = async () => {
    setBusy('login');
    setMessage('正在登录…');
    try {
      const { account: signedInAccount } = await passwordLogin(accountName, password);
      onSignedIn(signedInAccount, 'cookie');
      setPassword('');
      setMessage('');
    } catch (error: any) {
      setMessage(error.message || '登录失败。');
    } finally {
      setBusy(null);
    }
  };
  const confirmWechatCode = async () => { try { setBusy('login'); setMessage('正在核验登录码…'); if (!gateway) throw Error('账号服务尚未配置。'); const response = await fetch(`${gateway}/wechat/web-login?code=${encodeURIComponent(loginCode.trim().toUpperCase())}`, { credentials: 'include' }), body = await response.json(); if (!response.ok) throw Error(body.error || '登录码无效。'); if (!body.actionUrl) throw Error('登录码无效或已过期。'); rememberEditorLocation(); window.location.assign(body.actionUrl); } catch (error: any) { setMessage(error.message || '登录失败。'); setBusy(null); } };
  const register = async () => { try { if (password !== confirmPassword) throw Error('两次密码输入不一致。'); setBusy('register'); setMessage(avatar ? '正在上传头像并创建账号…' : '正在创建账号…'); const avatarData = avatar ? await compressAvatar(avatar) : undefined; const response = await fetch(`${gateway}/wechat/registration?token=${encodeURIComponent(registrationToken)}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountName, displayName: name, password, avatarData }) }), body = await response.json(); if (!response.ok) throw Error(body.error || '注册失败。'); window.location.assign(body.actionUrl); } catch (error: any) { setMessage(error.message || '注册失败。'); setBusy(null); } };
  const logout = async () => {
    setBusy('logout');
    setMessage('正在退出登录…');
    try {
      await endGameSession();
      onLogout();
      setPassword('');
      setLoginCode('');
      setAvatar(null);
      setAvatarPreview('');
      setMode('qr');
      setMessage('');
      setDeleteConfirm(false);
      onTabChange('profile');
    } catch (error: any) {
      setMessage(error.message || '退出登录失败，请重试。');
    } finally {
      setBusy(null);
    }
  };
  const destroy = async () => { try { setBusy('delete'); setMessage('正在注销账号并删除资料…'); await deleteGameAccount(accessToken); onLogout(); onClose(); setDeleteConfirm(false); setMessage(''); } catch (error: any) { setMessage(error.message || '注销账号失败。'); } finally { setBusy(null); } };
  const busyLabel = (label: string, current: typeof busy) => busy === current ? '处理中…' : label;
  const fileInput = <input ref={avatarInput} type="file" accept="image/*" className="hidden" onChange={event => chooseAvatar(event.target.files?.[0])} />;

  const fieldClass = 'w-full rounded-xl border border-m3-outline-variant bg-white/90 px-3.5 py-2.5 text-sm text-m3-on-surface outline-none transition placeholder:text-m3-secondary/70 focus:border-m3-primary focus:ring-3 focus:ring-m3-primary/15';
  const primaryBtnClass = 'workspace-control w-full rounded-xl bg-m3-primary py-2.5 text-sm font-bold text-white shadow-[0_6px_16px_-6px_rgba(52,109,179,0.55)] hover:bg-[#285489] disabled:opacity-55';
  const loginPanel = mode === 'password' ? (
    <div className="flex flex-col items-center gap-4">
      <div className="text-center">
        <h2 className="text-xl font-black tracking-tight text-m3-on-surface">账号密码登录</h2>
        <p className="mt-1 text-xs text-m3-secondary">使用已绑定的 Busline 账号登录</p>
      </div>
      <div className="w-full space-y-3">
        <input value={accountName} onChange={event => setAccountName(event.target.value.toLowerCase())} placeholder="登录账号" className={fieldClass} />
        <input type="password" value={password} onChange={event => setPassword(event.target.value)} placeholder="密码" className={fieldClass} />
        <button disabled={!!busy} onClick={() => void loginWithPassword()} className={primaryBtnClass}>{busyLabel('登录', 'login')}</button>
      </div>
      <button disabled={!!busy} onClick={() => { setMode('qr'); setMessage(''); }} className="text-xs font-semibold text-m3-primary transition hover:text-[#285489]">使用公众号登录码</button>
    </div>
  ) : (
    <div className="flex flex-col items-center gap-4">
      <div className="text-center">
        <h2 className="text-xl font-black tracking-tight text-m3-on-surface">公众号登录</h2>
        <p className="mt-1 text-xs leading-5 text-m3-secondary">微信扫码关注公众号后发送「账户登录」<br />将收到的 8 位动态码填入下方</p>
      </div>
      <div className="rounded-2xl bg-white p-3 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.14)] ring-1 ring-m3-outline-variant/60">
        <img src="/wechat-official-account-qr.jpg" alt="巴士线路图公众号二维码" className="h-48 w-48 rounded-xl" />
      </div>
      <div className="w-full space-y-3">
        <input value={loginCode} onChange={event => setLoginCode(event.target.value.toUpperCase())} maxLength={8} placeholder="请输入 8 位登录码"
          className={`${fieldClass} text-center font-mono text-base font-bold tracking-[0.26em] placeholder:font-sans placeholder:text-sm placeholder:font-medium placeholder:tracking-normal`} />
        <button disabled={!!busy} onClick={() => void confirmWechatCode()} className={primaryBtnClass}>{busyLabel('使用登录码登录', 'login')}</button>
      </div>
      <button disabled={!!busy} onClick={() => { setMode('password'); setMessage(''); }} className="text-xs font-semibold text-m3-secondary transition hover:text-m3-primary">账号密码登录</button>
    </div>
  );
  const registerPanel = (
    <div className="flex flex-col items-center gap-4">
      <div className="text-center">
        <button type="button" onClick={() => avatarInput.current?.click()} className="relative mx-auto block h-20 w-20 rounded-full ring-4 ring-m3-primary-container transition hover:scale-105 focus:outline-none">
          <Avatar name={name || '人'} image={avatarPreview} className="h-20 w-20 text-3xl" />
          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-m3-on-surface px-2.5 py-0.5 text-[10px] font-bold text-white shadow-sm">上传头像</span>
        </button>
        {fileInput}
        <h2 className="mt-4 text-xl font-black tracking-tight text-m3-on-surface">完成注册</h2>
        <p className="mt-1 text-xs leading-5 text-m3-secondary">填写账号、昵称和密码。头像可选，未上传时使用昵称首字。</p>
      </div>
      <div className="w-full space-y-2.5">
        <input value={accountName} onChange={event => setAccountName(event.target.value.toLowerCase())} placeholder="登录账号（小写字母、数字或下划线）" className={fieldClass} />
        <input value={name} onChange={event => setName(event.target.value)} placeholder="昵称" className={fieldClass} />
        <input type="password" value={password} onChange={event => setPassword(event.target.value)} placeholder="设置密码（至少 8 位）" className={fieldClass} />
        <input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="再次输入密码" className={fieldClass} />
        <button disabled={!!busy} onClick={() => void register()} className={primaryBtnClass}>{busyLabel('注册并登录', 'register')}</button>
      </div>
    </div>
  );

  const profileContent = account && (
    <section className="mx-auto max-w-lg space-y-5">
      <h2 className="text-xl font-black">个人资料</h2>
      <div className="flex items-center gap-4">
        <button type="button" disabled={!!busy} onClick={() => avatarInput.current?.click()} className="shrink-0 text-center text-xs font-bold text-m3-primary">
          <Avatar name={name || account.displayName} image={avatarPreview || account.avatarUrl} className="mx-auto mb-1 h-16 w-16 text-2xl" />
          更换头像
        </button>
        {fileInput}
        <label className="min-w-0 flex-1 space-y-1 text-sm font-bold">
          <span>昵称</span>
          <input value={name} onChange={event => setName(event.target.value)} placeholder={account.displayName}
            className="w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2.5" />
        </label>
      </div>
      <button type="button" disabled={!!busy} onClick={() => void save()} className="w-full rounded-xl bg-m3-primary py-3 font-bold text-white disabled:opacity-60">{busyLabel('保存资料', 'save')}</button>
      <section className="border-t border-m3-outline-variant/30 pt-4">
        <h3 className="text-sm font-black">游戏数据</h3>
        <p className="mt-1 text-sm text-slate-600">已建立排行榜会话的对局会提交成绩。</p>
      </section>
      <section className="border-t border-m3-outline-variant/30 pt-4">
        {deleteConfirm ? <>
          <p className="mb-3 text-sm text-slate-600">注销后，账号资料、绑定关系与游戏成绩无法恢复。</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!!busy} onClick={() => void destroy()} className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">{busyLabel('确认永久注销', 'delete')}</button>
            <button type="button" disabled={!!busy} onClick={() => setDeleteConfirm(false)} className="rounded-xl border px-4 py-2 text-sm font-bold">取消</button>
          </div>
        </> : <button type="button" disabled={!!busy} onClick={() => setDeleteConfirm(true)} className="rounded-xl border border-red-200 px-4 py-2 text-sm font-bold text-red-600">注销账号</button>}
      </section>
    </section>
  );

  const openAccount = () => {
    if (open) return;
    setMode(registrationToken ? 'register' : 'qr');
    if (account) setName(account.displayName);
    setMessage('');
    onOpen();
  };

  const navItems = [
    { id: 'profile' as const, label: '个人主页', Icon: UserRound },
    { id: 'general' as const, label: '应用设置', Icon: SlidersHorizontal },
    { id: 'about' as const, label: '关于', Icon: Info },
  ].filter(item => !profileOnly || item.id === 'profile');

  const modal = (
    <AnimatePresence>
      {open && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
        className="fixed inset-0 z-[220] flex items-center justify-center bg-[#162743]/34 p-3 backdrop-blur-md pointer-events-auto sm:p-6" onClick={close}>
        <motion.div role="dialog" aria-modal="true" aria-label="个人主页"
          initial={{ opacity: 0, scale: .96, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: .97, y: 8 }}
          transition={{ type: 'spring', damping: 28, stiffness: 320 }}
          onClick={event => event.stopPropagation()}
          className="profile-workspace relative flex h-[660px] max-h-[86dvh] w-full max-w-[880px] flex-col overflow-hidden rounded-[24px] border border-m3-outline-variant/75 bg-m3-surface shadow-[0_28px_72px_-16px_rgba(22,39,67,0.28)] md:flex-row">
          <nav aria-label="个人主页导航" className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-m3-outline-variant/50 bg-m3-surface-container/85 p-3 pr-14 md:w-[224px] md:flex-col md:items-stretch md:border-b-0 md:border-r md:p-4">
            <div className="hidden items-center gap-2.5 px-2 pb-3 pt-1 md:flex">
              <Avatar name={account?.displayName || '人'} image={account?.avatarUrl} className="h-9 w-9 shrink-0 text-sm ring-2 ring-white" />
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-m3-on-surface">{account ? account.displayName : '巴士线路图'}</p>
                <p className="truncate text-[11px] font-medium text-m3-secondary">{account ? '已登录账号' : '未登录'}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 md:flex-col md:items-stretch">
              {navItems.map(({ id, label, Icon }) => {
                const active = tab === id;
                return (
                  <button key={id} type="button" disabled={!!busy} aria-current={active ? 'page' : undefined}
                    onClick={() => onTabChange(id)}
                    className={`workspace-control flex min-w-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold md:px-3.5 md:py-2.5 md:text-[13px] ${active ? 'bg-m3-primary-container text-m3-on-primary-container shadow-[0_1px_2px_rgba(22,39,67,0.06)]' : 'text-m3-secondary hover:bg-m3-surface/80 hover:text-m3-on-surface'}`}>
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
            {account && <button type="button" disabled={!!busy} onClick={() => { onTabChange('profile'); void logout(); }}
              className="workspace-control flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-red-600 hover:bg-red-50/90 disabled:opacity-60 md:mt-auto md:px-3.5 md:py-2.5 md:text-[13px]">
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              {busyLabel('退出登录', 'logout')}
            </button>}
          </nav>
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <button type="button" aria-label="关闭" disabled={!!busy} onClick={close}
              className="workspace-control absolute right-3.5 top-3.5 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-m3-outline-variant/60 bg-m3-surface/95 text-m3-secondary shadow-xs hover:bg-m3-surface-container hover:text-m3-on-surface disabled:opacity-50 sm:right-4 sm:top-4">
              <X className="h-4 w-4" />
            </button>
            <div key={tab} className="custom-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto px-5 pb-6 pt-14 sm:px-8 md:pb-8 md:pt-12">
              {tab !== 'profile' ? children : <div className="flex min-h-full flex-col justify-center">
                {authLoading ? <div role="status" className="flex min-h-[280px] flex-col items-center justify-center gap-4">
                  <span className="h-9 w-9 animate-spin rounded-full border-3 border-m3-primary/20 border-t-m3-primary" />
                  <p className="text-sm font-bold text-m3-secondary">正在确认登录状态…</p>
                </div> : account ? profileContent : <section className="mx-auto w-full max-w-[340px]">
                  {mode === 'register' ? registerPanel : loginPanel}
                </section>}
                {message && <p role="status" className="mx-auto mt-5 w-full max-w-md rounded-xl border border-m3-outline-variant/60 bg-m3-surface-container/90 px-3.5 py-2.5 text-center text-xs font-medium text-m3-on-surface">{message}</p>}
              </div>}
            </div>
          </div>
        </motion.div>
      </motion.div>}
    </AnimatePresence>
  );

  return <>
    {!open && !hideTrigger && <button type="button" aria-label="打开个人主页" onClick={openAccount}
      className={`workspace-control pointer-events-auto fixed right-4 top-5 z-[60] h-[46px] w-[46px] rounded-full border-2 border-m3-surface/95 bg-m3-primary shadow-[0_6px_20px_-6px_rgba(22,39,67,0.28)] hover:scale-105 active:scale-95 ${triggerClassName}`}>
      <Avatar name={account?.displayName || '人'} image={account?.avatarUrl} className="h-full w-full text-base shadow-none" />
    </button>}
    {typeof document !== 'undefined' ? createPortal(modal, document.body) : modal}
  </>;
}
