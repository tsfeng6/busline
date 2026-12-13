import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { routeEditFields, routeEditRequest, routeEditStates, type EditItem, type EditOrder } from '../../utils/routeEditClient';
import { button, input, panel } from './styles';

export function AdminOrders({ history, revision }: { history: boolean; revision: number }) {
  const [city, setCity] = useState('');
  const [state, setState] = useState(() => new URLSearchParams(location.search).get('state') || '');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<EditOrder[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<EditOrder>();
  const [detail, setDetail] = useState<{ items: EditItem[]; total: number }>();
  const detailDialog = useRef<HTMLDialogElement>(null);
  const [detailOffset, setDetailOffset] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    const params = new URLSearchParams({ offset: String(offset) });
    if (city) params.set('city', city);
    if (state && !history) params.set('state', state);
    routeEditRequest<{ records?: EditOrder[]; orders?: EditOrder[]; cities?: string[]; hasMore?: boolean }>(
      (history ? '/history?' : '/admin/orders?') + params, undefined, controller.signal)
      .then(response => { setRows(response.records ?? response.orders ?? []); setCities(response.cities ?? []); setMore(Boolean(response.hasMore)); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [history, city, state, offset, revision]);
  useEffect(() => {
    if (!selected) return;
    const modal = detailDialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, [selected]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    setDetail(undefined);
    routeEditRequest<{ items: EditItem[]; total: number }>(`/orders/${selected.id}?offset=${detailOffset}`, undefined, controller.signal)
      .then(setDetail).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [selected, detailOffset]);
  return <section className={panel}>
    <div className="flex flex-wrap gap-2 p-4">
      {history ? <select aria-label="筛选城市" className={input} value={city} onChange={event => { setSelected(undefined); setOffset(0); setCity(event.target.value); }}>
        <option value="">全部城市</option>{cities.map(value => <option key={value}>{value}</option>)}</select> :
        <select aria-label="筛选审核状态" className={input} value={state} onChange={event => {
          setSelected(undefined); setState(event.target.value); setOffset(0);
        }}><option value="">全部状态</option>{Object.entries(routeEditStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}
      {!history && <a href="/edit/?mode=review" className={button + ' ml-auto'}>打开审核地图 <ArrowUpRight size={15}/></a>}
    </div>
    {error && !selected && <p role="alert" className="p-4 text-sm text-red-800">{error}</p>}
    <div className="console-table-wrap"><table className="console-table w-full text-left text-sm">
      <thead className="border-y border-slate-200 bg-slate-50 text-slate-600"><tr>
        {['城市', history ? '审核时间' : '更新时间', '方向', '状态', ''].map(title => <th key={title} className="px-4 py-3 font-semibold">{title}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map(row => <tr key={row.id} className="console-row">
          <td className="px-4 py-3 font-semibold">{row.city}</td><td data-label="时间" className="px-4 py-3 tabular-nums">{new Date(row.updated).toLocaleString('zh-CN')}</td>
          <td data-label="线路方向" className="px-4 py-3">{row.count ?? '—'}</td><td data-label="状态" className="px-4 py-3"><span className="console-badge" data-status={row.state}>{routeEditStates[row.state]}</span></td>
          <td className="px-4 py-3"><button className={button} onClick={() => {
            setDetailOffset(0); setSelected(row);
          }}>查看详情</button></td>
        </tr>)}
        {!rows.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">
          {loading ? '正在读取…' : history ? '暂无变更记录。' : '没有符合条件的提交。'}</td></tr>}
      </tbody>
    </table></div>
    {(offset > 0 || more) && <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
      <button className={button} disabled={loading || !offset} onClick={() => setOffset(offset - 50)}>上一页</button>
      <button className={button} disabled={loading || !more} onClick={() => setOffset(offset + 50)}>下一页</button>
    </div>}
    {selected && <dialog ref={detailDialog} className="workspace-dialog console-detail" aria-labelledby="console-detail-title"
      onCancel={event => { event.preventDefault(); setSelected(undefined); }}>
      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex items-center justify-between"><h2 id="console-detail-title" className="font-bold">{selected.city} · {routeEditStates[selected.state]}</h2>
          <button className={button + " workspace-icon"} aria-label="关闭详情" title="关闭详情" onClick={() => setSelected(undefined)}><X size={17}/></button></div>
        {selected.authorName && <p className="text-sm">提交者：{selected.authorName}</p>}
          {selected.publicationError && <p role="status" className="text-sm text-red-800">{selected.publicationError}</p>}
          {selected.reviewerName && <p className="text-sm">审核员：{selected.reviewerName}</p>}
        {selected.decision && <p className="whitespace-pre-wrap text-sm">审核意见：{selected.decision}</p>}
        {detail ? <><ul className="divide-y divide-slate-100">{detail.items.map(item => <li key={item.item_id} className="space-y-1 py-2 text-sm">
          <strong>{item.kind === 'new' ? '新增' : item.kind === 'deleted' ? '删除（不存在线路）' : '修改'} · {item.name}</strong>
          {!!item.sameName && <p className="text-amber-800">已有同名线路，请到审核地图核对方向。</p>}
          {!!item.fields.length && <p className="text-slate-600">{item.fields.map(field => routeEditFields[field]).join('、')}</p>}
          {item.reason && <p className="whitespace-pre-wrap text-slate-600">{item.reason}</p>}
        </li>)}</ul>{detail.total > 100 && <div className="flex gap-2">
          <button className={button} disabled={!detailOffset} onClick={() => setDetailOffset(detailOffset - 100)}>上一组</button>
          <button className={button} disabled={detailOffset + 100 >= detail.total} onClick={() => setDetailOffset(detailOffset + 100)}>下一组</button>
        </div>}</> : error ? <p role="alert" className="text-sm text-red-800">{error}</p> : <p className="text-sm">正在读取提交详情…</p>}
      </div>
    </dialog>}
  </section>;
}
