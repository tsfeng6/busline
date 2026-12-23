import { challengeWeekStart, dateText, WEEK_MS, type Challenge } from './provinceChallenge';
import { lobbyLabels } from './lobbyGroups';

// ISO week year follows Thursday. January 4 is always in week 1.
export function weekCode(monday: number) {
  const year = dateText(monday + 3 * 86400000).slice(0, 4);
  const first = challengeWeekStart(Date.parse(year + '-01-04T00:00:00+08:00'));
  return year + 'W' + String(1 + (monday - first) / WEEK_MS).padStart(2, '0');
}

export function weeklyDefaults(monday: number, now: number, source?: Challenge) {
  const title = source?.name.replace(/^\d{2,4}W\d{1,2}\s+/i, '') || '周度挑战';
  return {
    id: '',
    ended: false,
    name: (weekCode(monday) + ' ' + title).slice(0, 48),
    labels: lobbyLabels(['周度挑战', ...(source?.labels ?? [])]),
    start: Math.max(monday, Math.floor(now / 60000) * 60000),
    end: monday + WEEK_MS,
  };
}
