import { useEffect, useRef, useState } from 'react';
import { establishGameSession, gameAccountEnabled, getGameAccount, type GameAccount } from '../../utils/gameAccount';

export function useGameAccount(onError: (message: string) => void) {
  const [gameAccount, setGameAccount] = useState<GameAccount | null>(null);
  // The literal marker means that the authenticated session is held only in
  // the HttpOnly gateway cookie, never in JavaScript-accessible storage.
  const [gameAccessToken, setGameAccessToken] = useState('');
  // Do not show a login prompt until the HttpOnly session restore has answered.
  // On slower gateways this prevents a signed-in player from briefly seeing
  // the unauthenticated state before their profile arrives.
  const [gameAuthLoading, setGameAuthLoading] = useState(gameAccountEnabled);
  const gameSessionRestoreRef = useRef<ReturnType<typeof getGameAccount> | null>(null);
  const editorLoginReturn = useRef('');
  // Supabase's server-generated magic link returns the short-lived session in
  // the fragment. Remove it from the address bar and establish the cookie
  // before reading the profile.
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    // Supabase may normalize an allowed redirect URL to the Site URL and drop
    // its query string. The fragment is never sent to the server, so accepting
    // its access token here is safe and makes either redirect form work.
    const accessToken = fragment.get('access_token');
    const refreshToken = fragment.get('refresh_token') || undefined;
    if (!gameAccountEnabled) return;
    let cancelled = false;
    setGameAuthLoading(true);
    if (!gameSessionRestoreRef.current) {
      if (accessToken) {
        window.history.replaceState({}, '', window.location.pathname + window.location.search);
        try {
          editorLoginReturn.current = sessionStorage.getItem('busline_after_wechat_edit') || '';
          sessionStorage.removeItem('busline_after_wechat_edit');
        } catch { /* Session storage is optional. */ }
      }
      gameSessionRestoreRef.current = accessToken
        ? establishGameSession(accessToken, refreshToken)
        : getGameAccount();
    }
    const pendingProfile = gameSessionRestoreRef.current;
    const restore = async () => {
      try {
        const { account } = await pendingProfile;
        if (cancelled) return;
        if (/^\/edit\/(?:\?|$)/.test(editorLoginReturn.current)) {
          window.location.replace(editorLoginReturn.current);
          return;
        }
        setGameAccount(account);
        setGameAccessToken('cookie');
      } catch (error) {
        if (cancelled) return;
        if ((error as { status?: number } | null)?.status !== 401) onError('暂时无法确认登录状态，请稍后重试。');
      } finally {
        if (!cancelled) {
          setGameAuthLoading(false);
        }
      }
    };
    void restore();
    return () => { cancelled = true; };
  }, []);
  return { gameAccount, setGameAccount, gameAccessToken, setGameAccessToken, gameAuthLoading, setGameAuthLoading };
}
