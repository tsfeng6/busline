import { useEffect, useState } from 'react';
import { MessageSquare, Pencil, Send, Star, Trash2 } from 'lucide-react';

type CommentRating = {
  overall: number;
  punctuality: number;
  headway: number | null;
  comfort: number;
  speed: number;
};

type RouteCommentItem = {
  id: number;
  nickname: string;
  content: string;
  createdAt: number;
  isMine: boolean;
  rating: CommentRating | null;
};

type CommentsResponse = {
  total: number;
  page: number;
  lastPage: number;
  myComment?: RouteCommentItem | null;
  comments: RouteCommentItem[];
};

const MAX_LEN = 100;

function formatCommentTime(ms: number) {
  const diff = Date.now() - ms;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const now = new Date();
  if (d.getFullYear() === now.getFullYear()) {
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function RouteCommentsSection({
  city,
  routeName,
  signedIn,
  suspended = false,
  ratingRevision = 0,
  onRequireSignIn,
  onTotalChange,
}: {
  city: string;
  routeName: string;
  signedIn: boolean;
  suspended?: boolean;
  ratingRevision?: number;
  onRequireSignIn: () => void;
  onTotalChange?: (total: number) => void;
}) {
  const [comments, setComments] = useState<RouteCommentItem[]>([]);
  const [myComment, setMyComment] = useState<RouteCommentItem | null>(null);
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const cleanCity = city.trim();
  const cleanRoute = routeName.split(/[（(]/)[0].trim();
  const charCount = Array.from(draft.trim()).length;
  const rawCharCount = Array.from(draft).length;

  useEffect(() => {
    setComments([]);
    setMyComment(null);
    setEditing(false);
    setDraft('');
    setPage(1);
    setLastPage(1);
    setError('');
    if (!cleanCity || cleanCity === '全国' || !cleanRoute) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const qs = new URLSearchParams({ city: cleanCity, route: cleanRoute, page: '1', limit: '20' });
    fetch(`/route-editor/comments?${qs}`, { credentials: 'include', signal: controller.signal })
      .then(res => (res.ok ? res.json() : null))
      .then((data: CommentsResponse | null) => {
        if (controller.signal.aborted || !data) return;
        setComments(data.comments);
        setMyComment(data.myComment ?? data.comments.find(c => c.isMine) ?? null);
        setPage(data.page);
        setLastPage(data.lastPage);
        onTotalChange?.(data.total);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('评论加载失败，请稍后重试。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [cleanCity, cleanRoute, signedIn, ratingRevision]);

  const loadMore = async () => {
    if (loadingMore || page >= lastPage) return;
    setLoadingMore(true);
    setError('');
    try {
      const nextPage = page + 1;
      const qs = new URLSearchParams({ city: cleanCity, route: cleanRoute, page: String(nextPage), limit: '20' });
      const res = await fetch(`/route-editor/comments?${qs}`, { credentials: 'include' });
      const data: CommentsResponse | null = res.ok ? await res.json().catch(() => null) : null;
      if (!data) throw Error('加载更多评论失败。');
      setComments(prev => {
        const seen = new Set(prev.map(c => c.id));
        return [...prev, ...data.comments.filter(c => !seen.has(c.id))];
      });
      setPage(data.page);
      setLastPage(data.lastPage);
      onTotalChange?.(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载更多失败。');
    } finally {
      setLoadingMore(false);
    }
  };

  const startEditing = () => {
    if (suspended || !myComment) return;
    setDraft(myComment.content);
    setError('');
    setEditing(true);
  };

  const handleSubmit = async () => {
    if (suspended) return;
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    if (charCount < 1 || charCount > MAX_LEN || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/route-editor/comments', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city: cleanCity, route: cleanRoute, content: draft }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.comment) throw Error(data?.error || '发布评论失败，请重试。');
      const saved: RouteCommentItem = data.comment;
      setMyComment(saved);
      setEditing(false);
      setComments(prev => [saved, ...prev.filter(c => c.id !== saved.id && !c.isMine)]);
      setDraft('');
      onTotalChange?.(Number(data.total ?? comments.length + (data.updated ? 0 : 1)));
    } catch (err) {
      setError(err instanceof Error ? err.message : '发布评论失败。');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (deletingId !== null) return;
    setDeletingId(id);
    setError('');
    try {
      const res = await fetch(`/route-editor/comments/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw Error(data?.error || '删除失败。');
      setComments(prev => prev.filter(c => c.id !== id));
      if (myComment?.id === id) {
        setMyComment(null);
        setEditing(false);
        setDraft('');
      }
      if (typeof data?.total === 'number') onTotalChange?.(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败。');
    } finally {
      setDeletingId(null);
    }
  };

  const showComposer = !myComment || editing;

  return (
    <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
      {/* Compact composer */}
      <div className="shrink-0 border-b border-m3-outline-variant/25 bg-[#fbf9f3]/60 px-3.5 py-2.5">
        {!showComposer ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-500">
              {suspended ? '已停运线路，不可修改评论' : '你已评价过此线路（每条线路限评一次）'}
            </span>
            <button
              type="button"
              disabled={suspended}
              title={suspended ? '已停运线路不可评论' : undefined}
              onClick={startEditing}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                suspended
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-m3-primary-container text-m3-primary hover:bg-m3-primary hover:text-white cursor-pointer'
              }`}
            >
              <Pencil size={11} />
              修改评论
            </button>
          </div>
        ) : (
          <>
            <div className="relative">
              <textarea
                rows={2}
                disabled={suspended}
                value={draft}
                onChange={event => {
                  const chars = Array.from(event.target.value);
                  setDraft(chars.length > MAX_LEN ? chars.slice(0, MAX_LEN).join('') : event.target.value);
                  if (error) setError('');
                }}
                onFocus={() => {
                  if (!suspended && !signedIn) onRequireSignIn();
                }}
                onKeyDown={event => {
                  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                    event.preventDefault();
                    void handleSubmit();
                  }
                }}
                placeholder={
                  suspended
                    ? '已停运线路不可评论'
                    : signedIn
                      ? editing
                        ? '修改你的线路评论…（限100字）'
                        : '聊聊这条线路的乘车体验、发车规律…（限100字）'
                      : '登录后即可发表线路评论…'
                }
                className={`w-full resize-none rounded-xl border px-2.5 py-1.5 text-xs leading-relaxed outline-none ${
                  suspended
                    ? 'border-slate-200 bg-slate-100 text-slate-400 placeholder:text-slate-400 cursor-not-allowed'
                    : 'border-m3-outline-variant/45 bg-white text-slate-800 placeholder:text-slate-400 focus:border-m3-primary focus:ring-2 focus:ring-m3-primary/15'
                }`}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className={`text-[10px] font-medium tabular-nums ${rawCharCount >= MAX_LEN ? 'text-amber-600' : 'text-slate-400'}`}>
                {rawCharCount}/{MAX_LEN}
              </span>
              <div className="flex items-center gap-1.5">
                {editing && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setEditing(false);
                      setDraft('');
                      setError('');
                    }}
                    className="rounded-full bg-slate-200/80 px-2.5 py-1 text-[11px] font-bold text-slate-600 transition hover:bg-slate-200 cursor-pointer disabled:opacity-45"
                  >
                    取消
                  </button>
                )}
                <button
                  type="button"
                  disabled={suspended || (signedIn && (charCount < 1 || charCount > MAX_LEN || submitting))}
                  title={suspended ? '已停运线路不可评论' : undefined}
                  onClick={() => void handleSubmit()}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                    suspended
                      ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                      : 'bg-m3-primary text-white shadow-xs hover:bg-m3-primary/90 disabled:opacity-45 cursor-pointer'
                  }`}
                >
                  <Send size={11} />
                  {submitting ? '保存中' : editing ? '保存修改' : signedIn ? '发送' : '登录评论'}
                </button>
              </div>
            </div>
          </>
        )}
        {error && <p className="mt-1.5 text-[10px] font-semibold text-rose-600">{error}</p>}
      </div>

      {/* Comments list */}
      <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-3.5 py-2.5 overscroll-contain space-y-2">
        {loading ? (
          <p className="py-6 text-center text-xs text-slate-400">正在加载评论…</p>
        ) : comments.length === 0 ? (
          <div className="py-8 text-center">
            <MessageSquare size={22} className="mx-auto mb-1.5 text-slate-300" />
            <p className="text-xs font-medium text-slate-400">暂无评论，来写第一条吧</p>
          </div>
        ) : (
          <>
            {comments.map(item => (
              <div key={item.id} className="rounded-xl border border-m3-outline-variant/25 bg-white/85 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-[11px] font-bold text-slate-700">{item.nickname}</span>
                    {item.rating && (
                      <span
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-amber-700 border border-amber-200/70"
                        title={`准点 ${item.rating.punctuality.toFixed(1)} · 间隔 ${item.rating.headway !== null ? item.rating.headway.toFixed(1) : '—'} · 舒适 ${item.rating.comfort.toFixed(1)} · 速度 ${item.rating.speed.toFixed(1)}`}
                      >
                        <Star size={9} className="fill-amber-500 text-amber-500" />
                        {item.rating.overall.toFixed(1)}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="text-[10px] tabular-nums text-slate-400">{formatCommentTime(item.createdAt)}</span>
                    {item.isMine && !suspended && (
                      <button
                        type="button"
                        onClick={startEditing}
                        title="修改评论"
                        className="text-slate-400 hover:text-m3-primary transition cursor-pointer"
                      >
                        <Pencil size={11} />
                      </button>
                    )}
                    {item.isMine && (
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDelete(item.id)}
                        title="删除评论"
                        className="text-slate-400 hover:text-rose-600 transition cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </div>
                {item.rating && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] tabular-nums text-slate-400">
                    <span>准点 {item.rating.punctuality.toFixed(1)}</span>
                    {item.rating.headway !== null && <span>间隔 {item.rating.headway.toFixed(1)}</span>}
                    <span>舒适 {item.rating.comfort.toFixed(1)}</span>
                    <span>速度 {item.rating.speed.toFixed(1)}</span>
                  </div>
                )}
                <p className="mt-1 break-words whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{item.content}</p>
              </div>
            ))}
            {page < lastPage && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="w-full rounded-xl border border-m3-outline-variant/35 bg-white py-1.5 text-[11px] font-bold text-m3-primary hover:bg-m3-primary-container/25 transition cursor-pointer disabled:opacity-50"
              >
                {loadingMore ? '加载中…' : '加载更多评论'}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
