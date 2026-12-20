import { NICKNAME_LIMIT, nicknameSuggestion } from '../utils/textLimits';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Camera, ChevronRight, GitCommitHorizontal, Info, LogOut, ShieldAlert, Trophy, UserRound, X } from 'lucide-react';
import { compressAvatar, endGameSession, gameAccountGateway as gateway, getBestGameRank, passwordLogin, updateGameProfile, type GameAccount } from '../utils/gameAccount';
import { NotificationBell, useNotificationUnread } from '../features/notifications/NotificationBell';

type AccountTab = 'profile' | 'about';
type UserSummaryStats = {
  bestRank: number | null;
  submissionCount: number;
  approvedCount: number;
  daily: Record<string, number>;
  loaded: boolean;
};

const avatarInitials = (name: string) => {
  const value = name.trim() || '人';
  return /^[A-Za-z]/.test(value) ? (value.match(/[A-Za-z]/g)?.join('').slice(0, 2).toUpperCase() || '人') : value.slice(0, 1);
};

function Avatar({ name, image, className = '' }: { name: string; image?: string; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-full bg-m3-primary text-white shadow-sm ${className}`}>
      {image
        ? <img src={image} alt="用户头像" className="h-full w-full object-cover" />
        : <span className="flex h-full w-full items-center justify-center font-black">{avatarInitials(name)}</span>}
    </div>
  );
}


function ContributionHeatmap({ daily, weeks = 18 }: { daily: Record<string, number>; weeks?: number }) {
  const historyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const history = historyRef.current;
    if (history) history.scrollLeft = history.scrollWidth;
  }, []);

  const { columns, monthHeaders, totalRecent } = useMemo(() => {
    const nowUtc = Date.now() + 8 * 3600 * 1000;
    const today = new Date(nowUtc);
    const todayDow = today.getUTCDay(); // 0=Sun..6=Sat
    const totalDays = (weeks - 1) * 7 + todayDow + 1;
    const startMs = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) - (totalDays - 1) * 86400_000;

    const cols: { date: string; count: number; future?: boolean }[][] = [];
    const months: { col: number; label: string }[] = [];
    let lastMonth = -1;
    let sum = 0;

    for (let w = 0; w < weeks; w++) {
      const col: { date: string; count: number; future?: boolean }[] = [];
      for (let d = 0; d < 7; d++) {
        const idx = w * 7 + d;
        if (idx >= totalDays) {
          col.push({ date: '', count: 0, future: true });
          continue;
        }
        const dt = new Date(startMs + idx * 86400_000);
        const iso = dt.toISOString().slice(0, 10);
        const count = daily[iso] ?? 0;
        sum += count;
        if (d === 0 && dt.getUTCMonth() !== lastMonth) {
          lastMonth = dt.getUTCMonth();
          months.push({ col: w, label: `${lastMonth + 1}月` });
        }
        col.push({ date: iso, count });
      }
      cols.push(col);
    }
    return { columns: cols, monthHeaders: months, totalRecent: sum };
  }, [daily, weeks]);

  const cellColor = (count: number) => {
    if (count <= 0) return 'bg-[#e1e8f1]';
    if (count === 1) return 'bg-[#b8d7fb]';
    if (count === 2) return 'bg-[#79afe9]';
    if (count <= 4) return 'bg-[#407fc6]';
    return 'bg-[#204f88]';
  };

  return (
    <div className="rounded-xl border border-m3-outline-variant/45 bg-m3-surface-container-low p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <span className="font-bold text-slate-700">近 {weeks} 周提交记录（{totalRecent} 次）</span>
        <div className="flex items-center gap-1 text-[10px] text-m3-secondary">
          <span>少</span>
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#e1e8f1]" />
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#b8d7fb]" />
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#79afe9]" />
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#407fc6]" />
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#204f88]" />
          <span>多</span>
        </div>
      </div>
      <div className="flex gap-1.5">
        <div className="flex flex-col justify-between pb-[14px] pt-[29px] text-[10px] leading-none text-m3-secondary select-none">
          <span>一</span>
          <span>三</span>
          <span>五</span>
        </div>
        <div ref={historyRef} className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
          <div className="relative mb-1 h-3 text-[10px] text-m3-secondary select-none" style={{ minWidth: `${weeks * 13}px` }}>
            {monthHeaders.map(item => (
              <span key={`${item.col}-${item.label}`} className="absolute top-0 whitespace-nowrap" style={{ left: `${item.col * 13}px` }}>
                {item.label}
              </span>
            ))}
          </div>
          <div className="flex gap-[3px]" style={{ minWidth: `${weeks * 13}px` }}>
            {columns.map((col, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-[3px]">
                {col.map((cell, dIdx) => (
                  cell.future
                    ? <span key={dIdx} className="h-[10px] w-[10px]" />
                    : <span
                      key={dIdx}
                      title={`${cell.date}：${cell.count} 次提交`}
                      className={`h-[10px] w-[10px] rounded-[2px] ${cellColor(cell.count)}`}
                    />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

import { getWechatRegistrationToken } from '../utils/wechatToken';
export { getWechatRegistrationToken };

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
  notificationsEnabled?: boolean;
  open: boolean;
  tab: AccountTab;
  onTabChange: (tab: AccountTab) => void;
  onOpen: () => void;
  onClose: () => void;
  onSignedIn: (account: GameAccount, accessToken: string) => void;
  onLogout: () => void;
  children: ReactNode;
};

export function WechatAccountLink({ account, accessToken, authLoading, hideTrigger, triggerClassName = '', profileOnly, notificationsEnabled, open, tab, onTabChange, onOpen, onClose, onSignedIn, onLogout, children }: AccountCardProps) {
  const reduceMotion = useReducedMotion();
  const registrationToken = getWechatRegistrationToken();
  const [mode, setMode] = useState<'qr' | 'password' | 'register'>(registrationToken ? 'register' : 'qr');
  const [message, setMessage] = useState(''), [name, setName] = useState(''), [avatar, setAvatar] = useState<File | null>(null), [avatarPreview, setAvatarPreview] = useState('');
  const [accountName, setAccountName] = useState(''), [password, setPassword] = useState(''), [confirmPassword, setConfirmPassword] = useState(''), [loginCode, setLoginCode] = useState('');
  const [busy, setBusy] = useState<'save' | 'register' | 'login' | 'logout' | null>(null);
  const [showDeleteGuide, setShowDeleteGuide] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [stats, setStats] = useState<UserSummaryStats>({ bestRank: null, submissionCount: 0, approvedCount: 0, daily: {}, loaded: false });
  const avatarInput = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const notifications = useNotificationUnread(notificationsEnabled ? account?.id : undefined);

  const close = () => {
    if (busy) return;
    onClose();
    setMessage('');
    setShowDeleteGuide(false);
  };
  const chooseAvatar = (file?: File | null) => { if (!file) return; if (!file.type.startsWith('image/')) { setMessage('请选择图片文件。'); return; } setAvatar(file); setAvatarPreview(URL.createObjectURL(file)); setMessage(''); };
  useEffect(() => () => { if (avatarPreview) URL.revokeObjectURL(avatarPreview); }, [avatarPreview]);
  useEffect(() => { if (!registrationToken) return; void fetch(`${gateway}/wechat/registration?token=${encodeURIComponent(registrationToken)}`, { credentials: 'include' }).then(async response => { const body = await response.json(); if (!response.ok) throw Error(body.error); setName(nicknameSuggestion(body.nickname || '巴士玩家')); }).catch((error: any) => setMessage(error.message || '注册链接无效或已过期。')); }, [registrationToken]);

  useEffect(() => {
    if (!account) {
      setPopoverOpen(false);
      setStats({ bestRank: null, submissionCount: 0, approvedCount: 0, daily: {}, loaded: false });
      return;
    }
    setName(account.displayName);
  }, [account]);

  useEffect(() => {
    if (!account || (!popoverOpen && !open)) return;
    let cancelled = false;
    const loadStats = async () => {
      const [rankRes, editRes] = await Promise.all([
        getBestGameRank(accessToken).catch(() => ({ bestRank: null, bestScore: null })),
        fetch('/route-editor/me/stats', { credentials: 'include' })
          .then(res => (res.ok ? res.json() : null))
          .catch(() => null),
      ]);
      if (cancelled) return;
      setStats({
        bestRank: rankRes.bestRank,
        submissionCount: Number(editRes?.submissionCount ?? 0),
        approvedCount: Number(editRes?.approvedCount ?? 0),
        daily: (editRes?.daily && typeof editRes.daily === 'object') ? editRes.daily : {},
        loaded: true,
      });
    };
    void loadStats();
    return () => { cancelled = true; };
  }, [account, accessToken, popoverOpen, open]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) setPopoverOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !popoverRef.current?.querySelector('dialog[open]')) setPopoverOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [popoverOpen]);

  const save = async () => {
    try {
      setBusy('save');
      setMessage(avatar ? '正在上传头像并保存资料…' : '正在保存资料…');
      const result = await updateGameProfile(name || account!.displayName, avatar || undefined, accessToken);
      onSignedIn(result.account, accessToken);
      setAvatar(null);
      setAvatarPreview('');
      setMessage('资料已保存。');
    } catch (error: any) {
      setMessage(error.message || '保存失败。');
    } finally {
      setBusy(null);
    }
  };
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
  const register = async () => { try { const phone = accountName.trim(); if (!/^1[3-9]\d{9}$/.test(phone)) throw Error('请输入有效的 11 位手机号。'); if (password !== confirmPassword) throw Error('两次密码输入不一致。'); setBusy('register'); setMessage(avatar ? '正在上传头像并创建账号…' : '正在创建账号…'); const avatarData = avatar ? await compressAvatar(avatar) : undefined; const response = await fetch(`${gateway}/wechat/registration?token=${encodeURIComponent(registrationToken)}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountName: phone, displayName: name, password, avatarData }) }), body = await response.json(); if (!response.ok) throw Error(body.error || '注册失败。'); window.location.assign(body.actionUrl); } catch (error: any) { setMessage(error.message || '注册失败。'); setBusy(null); } };
  const logout = async () => {
    setBusy('logout');
    setMessage('正在退出登录…');
    try {
      await endGameSession();
      onLogout();
      setPopoverOpen(false);
      setPassword('');
      setLoginCode('');
      setAvatar(null);
      setAvatarPreview('');
      setMode('qr');
      setMessage('');
      setShowDeleteGuide(false);
      onTabChange('profile');
    } catch (error: any) {
      setMessage(error.message || '退出登录失败，请重试。');
    } finally {
      setBusy(null);
    }
  };
  const busyLabel = (label: string, current: typeof busy) => busy === current ? '处理中…' : label;
  const fileInput = <input ref={avatarInput} type="file" accept="image/*" className="hidden" onChange={event => chooseAvatar(event.target.files?.[0])} />;

  const fieldClass = 'w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3.5 py-2.5 text-base sm:text-sm text-m3-on-surface outline-none transition-colors placeholder:text-m3-secondary focus:border-m3-primary focus:ring-3 focus:ring-m3-primary/15';
  const primaryBtnClass = 'workspace-control w-full rounded-xl bg-m3-primary py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#285489] disabled:opacity-55';
  const loginPanel = mode === 'password' ? (
    <div className="flex flex-col items-center gap-4">
      <div className="text-center">
        <h2 className="text-xl font-bold text-m3-on-surface">手机号密码登录</h2>
        <p className="mt-1 text-xs text-m3-secondary">可使用已绑定的手机号或旧账号</p>
      </div>
      <div className="w-full space-y-3">
        <input aria-label="手机号或旧账号" autoComplete="username" value={accountName} onChange={event => setAccountName(event.target.value.toLowerCase())} placeholder="手机号 / 旧账号" className={fieldClass} />
        <input type="password" aria-label="密码" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="密码" className={fieldClass} />
        <button disabled={!!busy} onClick={() => void loginWithPassword()} className={primaryBtnClass}>{busyLabel('登录', 'login')}</button>
      </div>
      <button disabled={!!busy} onClick={() => { setMode('qr'); setMessage(''); }} className="text-xs font-semibold text-m3-primary transition hover:text-[#285489]">使用公众号登录码</button>
    </div>
  ) : (
    <div className="flex flex-col items-center gap-4">
      <div className="text-center">
        <h2 className="text-xl font-bold text-m3-on-surface">公众号登录</h2>
        <p className="mt-1 text-xs leading-5 text-m3-secondary">微信扫码关注公众号，发送「账户登录」<br />在下方输入收到的 8 位登录码</p>
      </div>
      <div className="rounded-2xl bg-white p-3 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.14)] ring-1 ring-m3-outline-variant/60">
        <img src="/wechat-official-account-qr.jpg" alt="巴士线路图公众号二维码" className="size-44 max-w-full rounded-xl sm:size-48" />
      </div>
      <div className="w-full space-y-3">
        <input aria-label="8 位登录码" autoComplete="one-time-code" value={loginCode} onChange={event => setLoginCode(event.target.value.toUpperCase())} maxLength={8} placeholder="请输入 8 位登录码"
          className={`${fieldClass} text-center font-mono text-base font-bold tracking-[0.26em] placeholder:font-sans placeholder:text-sm placeholder:font-medium placeholder:tracking-normal`} />
        <button disabled={!!busy} onClick={() => void confirmWechatCode()} className={primaryBtnClass}>{busyLabel('使用登录码登录', 'login')}</button>
      </div>
      <button disabled={!!busy} onClick={() => { setMode('password'); setMessage(''); }} className="text-xs font-semibold text-m3-secondary transition hover:text-m3-primary">手机号密码登录</button>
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
        <h2 className="mt-4 text-xl font-bold text-m3-on-surface">完成注册</h2>
        <p className="mt-1 text-xs leading-5 text-m3-secondary">填写手机号、昵称和密码。头像可选，未上传时使用昵称首字。</p>
      </div>
      <div className="w-full space-y-2.5">
        <input aria-label="手机号" autoComplete="tel" type="tel" inputMode="numeric" maxLength={11} value={accountName} onChange={event => setAccountName(event.target.value.replace(/\D/g, '').slice(0, 11))} placeholder="手机号（11 位，用于登录）" className={fieldClass} />
        <input aria-label="昵称" value={name} maxLength={NICKNAME_LIMIT} onChange={event => setName(event.target.value)} placeholder="昵称（支持中文，2–15 字）" className={fieldClass} />
        <input type="password" aria-label="设置密码" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="设置密码（至少 8 位）" className={fieldClass} />
        <input type="password" aria-label="确认密码" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="再次输入密码" className={fieldClass} />
        <button disabled={!!busy} onClick={() => void register()} className={primaryBtnClass}>{busyLabel('注册并登录', 'register')}</button>
      </div>
    </div>
  );

  // Redesigned mainstream personal center layout
  const logoutButton = (
    <button type="button" disabled={!!busy} onClick={() => { onTabChange('profile'); void logout(); }}
      className="workspace-control flex w-full items-center justify-center gap-2 rounded-xl bg-m3-surface-container-low px-3.5 py-3 text-[13px] font-semibold text-m3-secondary hover:bg-red-50 hover:text-red-700 disabled:opacity-60 md:justify-start">
      <LogOut className="size-4 shrink-0" aria-hidden="true" />
      {busyLabel('退出登录', 'logout')}
    </button>
  );

  const profileContent = account && (
    <div className="mx-auto max-w-xl space-y-5">
      {/* Header banner card */}
      <section className="overflow-hidden rounded-2xl border border-m3-outline-variant/50 bg-morandi-50 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => avatarInput.current?.click()}
            className="group relative size-14 sm:size-18 shrink-0 rounded-full ring-4 ring-white shadow-sm transition hover:scale-[1.03]"
            title="点击更换头像"
          >
            <Avatar name={name || account.displayName} image={avatarPreview || account.avatarUrl} className="h-full w-full text-2xl shadow-none" />
            <span className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center rounded-full bg-[#162743] text-white shadow-sm ring-2 ring-white transition group-hover:bg-m3-primary">
              <Camera className="h-3.5 w-3.5" />
            </span>
          </button>
          {fileInput}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words text-lg font-bold text-m3-on-surface sm:text-xl">{account.displayName}</h2>
            </div>
            <p className="mt-1 font-mono text-[11px] text-m3-secondary">ID: {account.id.slice(0, 8)}…</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2.5 py-1 text-xs font-bold text-slate-700 ring-1 ring-m3-outline-variant/40">
                <Trophy className="h-3.5 w-3.5 text-amber-500" />
                最佳排名：{stats.bestRank ? `#${stats.bestRank}` : '暂无'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2.5 py-1 text-xs font-bold text-slate-700 ring-1 ring-m3-outline-variant/40">
                <GitCommitHorizontal className="h-3.5 w-3.5 text-m3-primary" />
                累计提交：{stats.submissionCount} 次
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Basic profile card */}
      <section className="rounded-2xl border border-m3-outline-variant/50 bg-m3-surface p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-m3-on-surface">基础资料</h3>
          {avatar && <span className="text-[11px] font-semibold text-m3-primary">已选择新头像，点击保存生效</span>}
        </div>
        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-600">展示昵称（2–15 字）</span>
            <input
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder={account.displayName}
              maxLength={NICKNAME_LIMIT}
              className={fieldClass}
            />
          </label>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void save()}
              className="workspace-control rounded-xl bg-m3-primary px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#285489] disabled:opacity-55"
            >
              {busyLabel('保存修改', 'save')}
            </button>
          </div>
        </div>
      </section>

      {/* Contribution heatmap inside personal center too */}
      <section className="rounded-2xl border border-m3-outline-variant/50 bg-m3-surface p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-m3-on-surface">贡献热力图</h3>
          <span className="text-xs text-m3-secondary">已通过 {stats.approvedCount} 次</span>
        </div>
        <ContributionHeatmap daily={stats.daily} weeks={24} />
      </section>

      <div className="md:hidden">{logoutButton}</div>
      <section className="rounded-2xl border border-red-200/70 bg-red-50/35 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-black text-red-700">
              <ShieldAlert className="h-4 w-4" />
              账号注销
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">为保障账号安全，注销操作需在微信公众号中完成身份确认。</p>
          </div>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => setShowDeleteGuide(prev => !prev)}
            className="rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50"
          >
            {showDeleteGuide ? '收起指引' : '注销账号'}
          </button>
        </div>

        {showDeleteGuide && (
          <div className="flex flex-col gap-3 rounded-xl border border-red-200/80 bg-white p-4 sm:flex-row sm:items-center">
            <img src="/wechat-official-account-qr.jpg" alt="巴士线路图公众号二维码" className="h-28 w-28 shrink-0 rounded-xl border border-slate-200 p-1" />
            <div className="space-y-2 text-xs leading-relaxed text-slate-600">
              <p className="font-bold text-slate-800">请按以下步骤在微信公众号「巴士线路图」完成注销：</p>
              <ol className="list-decimal space-y-1 pl-4">
                <li>打开微信进入公众号「巴士线路图」，发送：<span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-slate-800">账号注销</span></li>
                <li>收到确认提示后，在 10 分钟内回复：<span className="rounded bg-red-50 px-1.5 py-0.5 font-mono font-bold text-red-700">我确认注销巴士线路图的账号</span></li>
              </ol>
              <p className="text-[11px] text-m3-secondary">注销后账号资料、微信绑定关系与游戏成绩将永久删除且无法恢复。</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );

  const openAccount = () => {
    if (open) return;
    setPopoverOpen(false);
    setMode(registrationToken ? 'register' : 'qr');
    if (account) setName(account.displayName);
    setMessage('');
    onOpen();
  };

  const handleTriggerClick = () => {
    if (account && !profileOnly) {
      setPopoverOpen(prev => !prev);
      return;
    }
    openAccount();
  };

  const navItems = [
    { id: 'profile' as const, label: '个人中心', Icon: UserRound },
    { id: 'about' as const, label: '关于', Icon: Info },
  ].filter(item => !profileOnly || item.id === 'profile');

  const modal = (
    <AnimatePresence>
      {open && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
        className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/30 p-3 backdrop-blur-sm pointer-events-auto sm:p-6" onClick={close}>
        <motion.div role="dialog" aria-modal="true" aria-label="个人中心"
          initial={{ opacity: 0, scale: .96, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: .97, y: 8 }}
          transition={reduceMotion ? { duration: 0 } : { type: 'spring', damping: 28, stiffness: 320 }}
          onKeyDown={event => {
            if (event.key === 'Escape' && !event.currentTarget.querySelector('dialog[open]')) {
              event.stopPropagation();
              close();
            }
          }}
          onClick={event => event.stopPropagation()}
          className="profile-workspace relative flex h-[650px] max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-[820px] flex-col overflow-hidden rounded-3xl border border-m3-outline-variant/75 bg-m3-surface shadow-2xl md:flex-row">
          <nav aria-label="个人中心导航" className={`${notificationsEnabled && account ? 'pr-24' : 'pr-12'} flex shrink-0 flex-wrap items-center gap-1.5 border-b border-m3-outline-variant/50 bg-m3-surface-container-low p-2 md:w-[196px] md:flex-col md:flex-nowrap md:overflow-y-auto md:items-stretch md:border-b-0 md:border-r md:p-4`}>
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
                    className={`workspace-control flex min-w-0 items-center gap-1.5 rounded-xl px-2 py-2.5 text-left text-xs font-bold md:px-3.5 md:py-2.5 md:text-[13px] ${active ? 'bg-m3-primary-container text-m3-on-primary-container shadow-xs' : 'text-m3-secondary hover:bg-m3-surface/80 hover:text-m3-on-surface'}`}>
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
            {account && <div className="mt-auto hidden md:block">{logoutButton}</div>}
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {notificationsEnabled && account && <NotificationBell key={account.id} unread={notifications.unread} onUnreadChange={notifications.updateUnread}
              className="absolute right-[50px] top-2 z-20 size-9 border-m3-outline-variant/60 bg-m3-surface text-m3-primary hover:bg-m3-primary-container md:hidden" />}
            <button type="button" autoFocus aria-label="关闭" disabled={!!busy} onClick={close}
              className="workspace-control absolute right-2 top-2 z-20 flex size-9 items-center justify-center rounded-xl border border-m3-outline-variant/60 bg-m3-surface/95 text-m3-secondary shadow-xs hover:bg-m3-surface-container hover:text-m3-on-surface disabled:opacity-50 md:right-3 md:top-3">
              <X className="h-4 w-4" />
            </button>
            <div key={tab} className="custom-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3 py-5 sm:px-6 md:py-8 md:pr-14">
              {tab !== 'profile' ? children : <div className={account ? '' : 'flex min-h-full flex-col justify-center'}>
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

  const avatarPopover = (
    <AnimatePresence>
      {popoverOpen && account && !open && !hideTrigger && (
        <motion.div
          initial={{ opacity: 0, y: -8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.96 }}
          transition={{ duration: reduceMotion ? 0 : 0.16 }}
          className="pointer-events-auto fixed right-4 top-[74px] z-[75] w-[348px] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-90px)] overflow-y-auto overscroll-contain rounded-2xl border border-m3-outline-variant/65 bg-m3-surface shadow-xl"
        >
          <div className="border-b border-m3-outline-variant/60 bg-morandi-50 p-4 text-m3-on-surface">
            <div className="flex items-center gap-3">
              <Avatar name={account.displayName} image={account.avatarUrl} className="h-12 w-12 shrink-0 text-lg ring-2 ring-white/85" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-bold">{account.displayName}</p>
                <p className="mt-0.5 text-xs text-m3-secondary">巴士线路图 · 已登录</p>
              </div>
              {notificationsEnabled && <NotificationBell key={account.id} unread={notifications.unread} onUnreadChange={notifications.updateUnread}
                className="relative h-10 w-10 self-start border-m3-outline-variant/60 bg-white text-m3-primary hover:bg-m3-primary-container" />}
            </div>
          </div>

          <div className="space-y-3 p-3.5">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-m3-outline-variant/45 bg-m3-surface-container-low px-2.5 py-2.5 text-center">
                <div className="text-lg font-black tabular-nums text-m3-on-surface">
                  {stats.loaded ? (stats.bestRank ? `#${stats.bestRank}` : '—') : '…'}
                </div>
                <div className="mt-0.5 text-xs font-semibold text-m3-secondary">最佳排名</div>
              </div>
              <div className="rounded-xl border border-m3-outline-variant/45 bg-m3-surface-container-low px-2.5 py-2.5 text-center">
                <div className="text-lg font-black tabular-nums text-m3-on-surface">
                  {stats.loaded ? stats.submissionCount : '…'}
                </div>
                <div className="mt-0.5 text-xs font-semibold text-m3-secondary">提交数量</div>
              </div>
            </div>

            <ContributionHeatmap daily={stats.daily} weeks={18} />
          </div>

          <div className="flex items-center justify-between border-t border-m3-outline-variant/40 bg-m3-surface-container-low px-3.5 py-2.5">
            <button
              type="button"
              onClick={openAccount}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold text-m3-on-surface transition hover:bg-m3-primary-container/60 hover:text-m3-primary cursor-pointer"
            >
              <UserRound className="h-4 w-4 text-m3-primary" />
              <span>个人中心</span>
              <ChevronRight className="h-3.5 w-3.5 text-m3-secondary" />
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void logout()}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition hover:bg-red-50 hover:text-red-600 cursor-pointer disabled:opacity-50"
            >
              {busyLabel('退出账号', 'logout')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={popoverRef} className="contents">
      {!open && !hideTrigger && (
        <button
          type="button"
          aria-label={account ? (notifications.unread > 0 ? '打开账号菜单，有未读通知' : '打开账号菜单') : '登录账号'}
          aria-expanded={popoverOpen}
          onClick={handleTriggerClick}
          className={`workspace-control pointer-events-auto fixed right-4 top-5 z-[60] h-[46px] w-[46px] rounded-full border-2 border-m3-surface/95 bg-m3-primary shadow-[0_6px_20px_-6px_rgba(22,39,67,0.28)] hover:scale-105 active:scale-95 ${triggerClassName}`}
        >
          <Avatar name={account?.displayName || '人'} image={account?.avatarUrl} className="h-full w-full text-base shadow-none" />
          {notifications.unread > 0 && <span aria-hidden="true" className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-m3-surface" />}
        </button>
      )}
      {avatarPopover}
      {typeof document !== 'undefined' ? createPortal(modal, document.body) : modal}
    </div>
  );
}
