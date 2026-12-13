import { contributionAgreement, contributionSources, contributionVersion, requiresSourceNote, type ContributionInput } from '../../utils/contributionAgreement';

export function ContributionFields({ value, onChange, disabled, multiple = false, signed = false }: {
  value: ContributionInput;
  onChange: (value: ContributionInput) => void;
  disabled?: boolean;
  multiple?: boolean;
  signed?: boolean;
}) {
  const fieldClass = 'block w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm';
  const noteRequired = requiresSourceNote(value.source);
  return <fieldset disabled={disabled} className="space-y-3 text-sm">
    <label className="block space-y-1 font-bold">
      {multiple ? '本次提交的资料来源' : '资料来源'}
      <select className={fieldClass} required value={value.source} onChange={event => onChange({
        ...value, source: event.target.value as ContributionInput['source'],
      })}>
        <option value="">请选择资料来源</option>
        {Object.entries(contributionSources).map(([source, label]) => <option key={source} value={source}>{label}</option>)}
      </select>
    </label>
    {value.source && <label className="block space-y-1 font-bold">
      来源说明{noteRequired ? '（必填）' : '（选填）'}
      <textarea className={fieldClass} required={noteRequired} maxLength={500} rows={2} value={value.sourceNote}
        placeholder={value.source === 'mixed' ? '请注明各线路或方向对应的来源' : '可填写调查日期、公告名称、链接或资料提供方'}
        onChange={event => onChange({ ...value, sourceNote: event.target.value })} />
    </label>}
    {!signed && <>
    <details open className="rounded-xl border border-m3-outline-variant p-3">
      <summary className="cursor-pointer font-bold text-m3-primary">贡献者协议 · {contributionVersion}</summary>
      <div className="mt-2 space-y-2 text-xs leading-5 text-m3-secondary">
        {contributionAgreement.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
      </div>
    </details>
    <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-1" required checked={value.accepted}
        onChange={event => onChange({ ...value, accepted: event.target.checked })} />
      我已阅读并同意贡献者协议
    </label>
    </>}
  </fieldset>;
}
