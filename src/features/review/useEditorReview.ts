import { useEffect, useRef, useState } from 'react';
import { reviewerContributionVersion, type ContributionReceipt } from '../../utils/contributionAgreement';
import { loadPublishedCities } from '../../utils/publishedTransit';
import type { PublishedCity } from '../../utils/localTransit';
import { routeEditRequest, type EditItem, type EditOrder, type RouteEditUser } from '../../utils/routeEditClient';
import type { EditorDrawer, EditorTab, RouteComparison } from '../../types/editorReview';

type ReviewData = { contribution?: ContributionReceipt; canReview?: boolean; order: EditOrder; items: EditItem[]; evidence: string[]; total: number };
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作失败，请稍后重试。';

export function useEditorReview({ signedIn, tab, drawer, version, onComparison }: {
  signedIn: boolean; tab: EditorTab; drawer?: EditorDrawer; version: number;
  onComparison: (pair: RouteComparison | null) => void;
}) {
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [user, setUser] = useState<RouteEditUser>();
  const [city, setCity] = useState('');
  const [orders, setOrders] = useState<EditOrder[]>([]);
  const [history, setHistory] = useState<EditOrder[]>([]);
  const [open, setOpen] = useState<ReviewData>();
  const reviewDetailsHeading = useRef<HTMLHeadingElement>(null);
  const reviewDetailsScroller = useRef<HTMLDivElement>(null);
  const reviewQueueTrigger = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState(0);
  const [listOffset, setListOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [kind, setKind] = useState('');
  const [field, setField] = useState('');
  const [item, setItem] = useState<EditItem>();
  const [comparison, setComparison] = useState<RouteComparison>();
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [publishedCities, setPublishedCities] = useState<PublishedCity[]>();
  const [reviewerCredit, setReviewerCredit] = useState<{ accepted: boolean }>();
  const [creditBusy, setCreditBusy] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [selectedOrders, setSelectedOrders] = useState<string[]>([]);
  const cities = user?.canManage
    ? [...new Set([...(publishedCities ?? []).map(entry => entry.city.trim().replace(/市$/, '')), ...user.reviewerCities])]
    : user?.reviewerCities ?? [];
  const currentCity = user?.canManage && !city ? '' : cities.includes(city) ? city : cities[0];
  useEffect(() => {
    if (!signedIn || tab !== 'review') return;
    let active = true;
    setCatalogError('');
    loadPublishedCities().then(rows => {
      if (active) setPublishedCities(rows);
    }).catch(error => { if (active) setCatalogError(errorMessage(error)); });
    return () => { active = false; };
  }, [signedIn, tab]);
  useEffect(() => {
    if (!signedIn) { setUser(undefined); setReviewerCredit(undefined); return; }
    const controller = new AbortController();
    routeEditRequest<RouteEditUser>('/me', undefined, controller.signal).then(account => {
      setUser(account);
    })
      .catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    routeEditRequest<{ accepted: boolean }>('/reviewer-contribution', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setReviewerCredit(result); })
      .catch(() => { /* reviewer credit is optional */ });
    return () => controller.abort();
  }, [signedIn, refresh]);
  async function acceptReviewerCredit() {
    if (creditBusy) return;
    setCreditBusy(true);
    try {
      await routeEditRequest('/reviewer-contribution', {
        method: 'POST', body: { accepted: true, version: reviewerContributionVersion },
      });
      setReviewerCredit({ accepted: true });
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setCreditBusy(false); }
  }
  useEffect(() => {
    if (!signedIn || (tab === 'review' && !currentCity && !user?.canManage)) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ review: '1', offset: String(listOffset) });
    if (currentCity) params.set('city', currentCity);
    const query = tab === 'review' ? '?' + params : '';
    setOrdersLoading(true);
    routeEditRequest<{ orders: EditOrder[]; hasMore?: boolean }>('/orders' + query, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setOrders(result.orders); setHasMore(Boolean(result.hasMore)); } })
      .catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); })
      .finally(() => { if (!controller.signal.aborted) setOrdersLoading(false); });
    if (tab === 'review' && currentCity) {
      routeEditRequest<{ records: EditOrder[] }>('/history?' + new URLSearchParams({ city: currentCity }), undefined, controller.signal)
        .then(result => setHistory(result.records)).catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    }
    return () => controller.abort();
  }, [signedIn, currentCity, listOffset, tab, version, refresh, drawer, user?.canManage]);
  useEffect(() => {
    if (!signedIn || (drawer !== 'orders' && tab !== 'review')) return;
    const timer = window.setInterval(() => setRefresh(value => value + 1), 12000);
    return () => window.clearInterval(timer);
  }, [signedIn, drawer, tab]);
  const reviewOrderId = tab === 'review' ? open?.order.id : undefined;
  useEffect(() => {
    if (reviewOrderId) reviewDetailsHeading.current?.focus({ preventScroll: true });
  }, [reviewOrderId]);

  function backToReviewQueue() {
    setOpen(undefined); setMessage(''); clearItem();
    requestAnimationFrame(() => reviewQueueTrigger.current?.focus({ preventScroll: true }));
  }
  function clearItem() {
    setItem(undefined); setComparison(undefined); onComparison(null);
  }
  function resetSelection() {
    setOpen(undefined); setOrders([]); setHistory([]); setListOffset(0); setHasMore(false);
    setMessage(''); setNote(''); setKind(''); setField(''); setSelectedOrders([]); clearItem();
  }
  async function preview(order: EditOrder, selected: EditItem) {
    const value = await routeEditRequest<RouteComparison>(`/orders/${order.id}/items/${selected.item_id}`);
    setItem(selected); setComparison(value); onComparison(value);
  }
  async function detail(id: string, page = 0, kindFilter = '', fieldFilter = '') {
    setBusy(true); setMessage(''); clearItem();
    const query = new URLSearchParams({ offset: String(page), kind: kindFilter, field: fieldFilter });
    try {
      const data = await routeEditRequest<ReviewData>(`/orders/${id}?${query}`);
      setOpen(data); setOffset(page);
      if (tab === 'review') reviewDetailsScroller.current?.scrollTo(0, 0);
      if (tab === 'review' && data.items[0]) await preview(data.order, data.items[0]);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function review(decision: 'approved' | 'rejected') {
    if (!open) return;
    setBusy(true); setMessage('');
    try {
      await routeEditRequest(`/orders/${open.order.id}/review`, { method: 'POST', body: { decision, reason: note } });
      setSelectedOrders(ids => ids.filter(id => id !== open.order.id));
      setOpen(undefined); setNote(''); clearItem(); setRefresh(value => value + 1);
      setMessage(decision === 'approved' ? '已记录审核结果，等待发布。' : '已驳回。');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function approveSelection() {
    setBusy(true); setMessage('');
    try {
      await routeEditRequest('/orders/review', { method: 'POST', body: { ids: selectedOrders } });
      setSelectedOrders([]); setOpen(undefined); clearItem(); setRefresh(value => value + 1);
      setMessage('已批准所选提交，等待发布。');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return {
    user, city, setCity, orders, history, open, setOpen, clearItem, reviewDetailsHeading, reviewDetailsScroller, reviewQueueTrigger,
    offset, listOffset, setListOffset, hasMore, kind, setKind, field, setField, item, setComparison,
    comparison, message, setMessage, note, setNote, busy, setBusy, setRefresh, publishedCities,
    reviewerCredit, creditBusy, catalogError, selectedOrders, setSelectedOrders, cities, currentCity,
    ordersLoading, acceptReviewerCredit, backToReviewQueue, resetSelection, preview, detail, review, approveSelection,
  };
}
