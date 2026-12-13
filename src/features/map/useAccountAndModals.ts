import { useEffect, useRef, useState } from 'react';
import { getWechatRegistrationToken } from '../../components/WechatAccountLink';

export interface UseAccountAndModalsOptions {
  adminGatewayUrl: string;
  setLoading: (loading: boolean) => void;
}

export function useAccountAndModals({ adminGatewayUrl, setLoading }: UseAccountAndModalsOptions) {
  const visitPingedRef = useRef(false);
  useEffect(() => {
    if (visitPingedRef.current) return;
    visitPingedRef.current = true;
    if (/^\/admin(?:\/|$)/.test(window.location.pathname)) return;
    void fetch('/route-editor/visit', { method: 'POST', keepalive: true }).catch(() => {});
  }, []);

  const [isAdminVerified, setIsAdminVerified] = useState(false);
  const [showSettings, setShowSettings] = useState(() => Boolean(getWechatRegistrationToken()));
  const [settingsTab, setSettingsTab] = useState<'profile' | 'about'>('profile');
  const [showQQGroup, setShowQQGroup] = useState(false);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [connectivityToast, setConnectivityToast] = useState<string | null>(null);
  const [apiErrorNotification, setApiErrorNotification] = useState<string | null>(null);

  // Check on mount if an API fallback notification was queued
  useEffect(() => {
    const fallbackMsg = localStorage.getItem('app_api_fallback_message');
    if (fallbackMsg) {
      localStorage.removeItem('app_api_fallback_message');
      setApiErrorNotification(fallbackMsg);
    }
  }, []);

  useEffect(() => {
    if (apiErrorNotification) {
      const timer = setTimeout(() => setApiErrorNotification(null), 9000);
      return () => clearTimeout(timer);
    }
  }, [apiErrorNotification]);

  useEffect(() => {
    const handleWindowError = (e: ErrorEvent) => {
      const msg = String(e.message || '').toUpperCase();
      if (
        msg.includes('INVALID_USER_KEY')
        || msg.includes('USERKEY_PLAT_NOMATCH')
        || msg.includes('INVALID_USER_SCODE')
        || msg.includes('KEY_NOT_EXIST')
      ) {
        setApiErrorNotification('地图服务配置异常，请稍后重试。');
      } else if (msg.includes('DAILY_QUERY_OVER_LIMIT') || msg.includes('OVER_LIMIT')) {
        setApiErrorNotification('公共高德 API 配额不足，请稍后再试；已有共享线路仍可查看。');
      }
    };

    const handleUnhandledRejection = (e: PromiseRejectionEvent) => {
      const reason = String(e.reason?.message || e.reason || '').toUpperCase();
      if (
        reason.includes('INVALID_USER_KEY')
        || reason.includes('USERKEY_PLAT_NOMATCH')
        || reason.includes('INVALID_USER_SCODE')
        || reason.includes('KEY_NOT_EXIST')
        || (reason.includes('AMAP') && (reason.includes('FAIL') || reason.includes('ERROR')))
      ) {
        setApiErrorNotification('公共高德服务暂时不可用，请稍后重试。');
      }
    };

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);

  const [footerClickCount, setFooterClickCount] = useState(0);
  const [lastFooterClickTime, setLastFooterClickTime] = useState(0);

  const handleFooterClick = () => {
    const now = Date.now();
    // Use a tighter interval (600ms instead of 800ms) to ensure accidental clicks don't chain easily
    if (now - lastFooterClickTime < 600) {
      const nextCount = footerClickCount + 1;
      if (nextCount >= 3) {
        if (isAdminVerified) {
          setIsAdminVerified(false);
          alert('管理员模式已退出！');
        } else {
          setShowAdminLogin(true);
          setAdminPassword('');
        }
        setFooterClickCount(0);
      } else {
        setFooterClickCount(nextCount);
      }
    } else {
      setFooterClickCount(1);
    }
    setLastFooterClickTime(now);
  };

  const handleAdminLoginVerify = async () => {
    try {
      if (!adminGatewayUrl) {
        alert('管理员服务尚未配置，无法验证密钥。');
        return;
      }
      setLoading(true);
      const trimmed = adminPassword.trim();
      const res = await fetch(`${adminGatewayUrl}/admin/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: trimmed }),
      });
      setLoading(false);

      if (res.ok) {
        const payload = await res.json();
        if (!payload?.sessionToken) {
          throw new Error('管理员会话创建失败');
        }
        setIsAdminVerified(true);
        setShowAdminLogin(false);
        setAdminPassword('');
        alert('安全密码验证成功！管理员模式已激活。');
      } else {
        alert('安全凭据校验失败！请确定输入正确的管理员私钥。');
      }
    } catch (err) {
      setLoading(false);
      console.error(err);
      alert('密码校验异常，无法连接到后台服务器进行验证。');
    }
  };

  const [contributorId, setContributorId] = useState<string | null>(() =>
    window.location.pathname === '/' ? new URLSearchParams(window.location.search).get('contributor') : null,
  );

  const closeContributorProfile = () => {
    setContributorId(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('contributor')) {
      url.searchParams.delete('contributor');
      window.history.replaceState(window.history.state, '', url);
    }
  };

  const openSignIn = () => {
    setSettingsTab('profile');
    setShowSettings(true);
  };

  return {
    isAdminVerified,
    setIsAdminVerified,
    showSettings,
    setShowSettings,
    settingsTab,
    setSettingsTab,
    showQQGroup,
    setShowQQGroup,
    showAdminLogin,
    setShowAdminLogin,
    adminPassword,
    setAdminPassword,
    connectivityToast,
    setConnectivityToast,
    apiErrorNotification,
    setApiErrorNotification,
    handleFooterClick,
    handleAdminLoginVerify,
    contributorId,
    setContributorId,
    closeContributorProfile,
    openSignIn,
  };
}
