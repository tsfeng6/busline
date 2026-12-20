export const ROUTE_NOTE_LIMIT = 100;
export const NICKNAME_LIMIT = 15;
export const NICKNAME_ERROR = `昵称须为 2–${NICKNAME_LIMIT} 个字。`;

// Match native maxlength without splitting an emoji at the end of an imported nickname.
export function nicknameSuggestion(value: string) {
  return value.slice(0, NICKNAME_LIMIT).replace(/[\uD800-\uDBFF]$/, '');
}
