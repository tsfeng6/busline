export function getWechatRegistrationToken() {
  const query = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return (query.get('wechat') === 'register' ? query.get('token') : fragment.get('wechat') === 'register' ? fragment.get('token') : '') || '';
}
