export function pageForPath(pathname: string) {
  if (/^\/admin(?:\/|$)/.test(pathname)) return 'admin';
  if (/^\/game(?:\/index\.html|\/)?$/.test(pathname)) return 'game';
  return 'map';
}

export function isEditPath(pathname: string) {
  return /^\/edit(?:\/index\.html|\/)?$/.test(pathname);
}
