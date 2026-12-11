export function avatarInitials(name: string) {
  return /^[A-Za-z]/.test(name) ? (name.match(/[A-Za-z]/g)?.join('').slice(0, 2).toUpperCase() || '玩') : name.slice(0, 1) || '玩';
}
