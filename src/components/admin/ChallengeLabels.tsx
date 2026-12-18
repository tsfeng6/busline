import {lobbyLabels} from '../../utils/lobbyGroups';
import { useState } from 'react';
import type { Challenge } from '../../utils/provinceChallenge';
import { input, button } from './styles';
export function ChallengeLabels({
  items,
  values,
  change,
}: {
  items: Challenge[];
  values: string[];
  change: (labels: string[]) => void;
}) {
  const [text, set] = useState('');
  const choices = [...new Set([...values, '周度挑战', '月度挑战', '长期挑战', '专项挑战', ...items.flatMap((c) => lobbyLabels(c.labels))])];
  function add() {
    const label = lobbyLabels([text.trim()])[0];
    if (!label || label === '全部挑战' || values.length >= 6) return;
    if (!values.includes(label)) change([...values, label]);
    set('');
  }
  return (
    <div className="space-y-2">
      <strong>挑战类型标签</strong> <span className="text-xs text-slate-500">可多选 · {values.length}/6</span>
      <div className="flex flex-wrap gap-2">
        {choices.map((x) => {
          const on = values.includes(x);
          return (
            <button
              key={x}
              disabled={!on && values.length >= 6}
              aria-pressed={on}
              className={
                'rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ' +
                (on ? 'bg-blue-700 text-white' : 'bg-blue-50 text-blue-900')
              }
              onClick={() => change(on ? values.filter((v) => v !== x) : [...values, x])}
            >
              {x}
              {on ? ' ×' : ''}
            </button>
          );
        })}
      </div>
      <div className="flex gap-2">
        <input
          className={input + ' min-w-0 flex-1'}
          aria-label="自定义挑战类型"
          maxLength={16}
          placeholder="输入新标签，回车添加"
          value={text}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }}
        />
        <button className={button} disabled={!text.trim() || text.trim() === '全部挑战' || values.length >= 6} onClick={add}>
          添加
        </button>
      </div>
    </div>
  );
}
