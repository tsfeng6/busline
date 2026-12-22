import { Search, X } from 'lucide-react';
import { routeSearchSummary, type BuslineSearchResult } from '../../utils/buslineSearch';
import type { useMapSearch } from '../map/useMapSearch';
import { MapSearchInput, SearchScopeButton } from '../map/MapSearchInput';

export function EditorSearchBar({ search, currentCity }: {
  search: ReturnType<typeof useMapSearch>;
  currentCity: string;
}) {
  const {
    editorSearchContainerRef, searchQuery, setSearchQuery, setEditorSearchedStop, dismissSearchSuggestions,
    showSuggestions, suggestionsLoading, suggestionsError, suggestions, selectBuslineSearchResult,
  } = search;
  return (
    <div
      ref={editorSearchContainerRef}
      className="absolute top-3 left-3 z-25 w-[min(calc(100%-1.5rem),22rem)]"
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
    >
      <div className="flex h-10 items-center gap-1.5 rounded-2xl border border-m3-outline-variant/75 bg-m3-surface/96 px-3 shadow-md backdrop-blur-md">
        <Search className="h-4 w-4 shrink-0 text-[#66768D]" />
        <MapSearchInput search={search}
          placeholder="搜索公交线路或站点…"
          aria-label="在编辑地图中搜索公交线路或站点"
          className="h-full min-w-0 flex-1 border-none bg-transparent text-sm font-medium text-slate-800 outline-none placeholder:text-[#66768D]"
        />
        {searchQuery && (
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={() => { setSearchQuery(''); setEditorSearchedStop(null); dismissSearchSuggestions(); }}
            className="shrink-0 p-1 text-[#66768D] hover:text-slate-800"
            title="清空搜索"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <SearchScopeButton search={search} currentCity={currentCity} />
      </div>
      {showSuggestions && searchQuery.trim().length > 0 && (
        <div
          role="listbox"
          aria-busy={suggestionsLoading}
          className="mt-1.5 max-h-[18rem] overflow-y-auto overscroll-contain rounded-2xl border border-m3-outline-variant/60 bg-m3-surface/98 py-1 shadow-xl backdrop-blur-xl"
        >
          {suggestionsLoading && <p role="status" className="px-4 py-2.5 text-xs text-slate-500">正在查找…</p>}
          {!suggestionsLoading && suggestions.length === 0 && <p role="status" className="px-4 py-2.5 text-xs text-slate-500">{suggestionsError || '暂无匹配线路或站点。'}</p>}
          {suggestions.filter((tip): tip is Extract<BuslineSearchResult, { type: 'busstop' | 'busline' }> => tip.type !== 'city').map(tip => (
            <button
              key={'ed:' + tip.type + ':' + tip.city + ':' + tip.name + ':' + (tip.type === 'busstop' ? tip.location.join(',') : tip.id || tip.line?.id || '')}
              type="button"
              role="option"
              title={tip.type === 'busline' ? '加入工作区' : undefined}
              aria-selected={false}
              onMouseDown={e => e.preventDefault()}
              onClick={() => void selectBuslineSearchResult(tip)}
              className="flex w-full flex-col gap-0.5 border-b border-m3-outline-variant/15 px-3.5 py-2 text-left transition-colors hover:bg-m3-primary/8 last:border-0"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-xs font-bold text-slate-800">{tip.name}</span>
                {tip.type === 'busline' ? (
                  <span className="shrink-0 rounded-full bg-m3-primary-container px-1.5 py-0.5 text-[9px] font-bold text-m3-on-primary-container">线路</span>
                ) : (
                  <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">站点</span>
                )}
                {tip.city && (
                  <span className="ml-auto shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                    {tip.city.replace(/(?:特别行政区|自治州|地区|盟|市)$/, '')}
                  </span>
                )}
              </div>
              <span className={tip.type === 'busline' ? 'break-words text-xs text-m3-secondary' : 'truncate text-[10px] font-medium text-slate-500'}>
                {tip.type === 'busline' ? routeSearchSummary(tip) || [tip.city, '加入工作区'].filter(Boolean).join(' · ')
                  : tip.sampleLines ? `途经 ${tip.sampleLines}` : tip.city}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
