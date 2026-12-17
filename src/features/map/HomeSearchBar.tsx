import { MapSearchInput, SearchScopeButton } from './MapSearchInput';
import { Search, X, Route } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { useMapSearch } from './useMapSearch';

interface HomeSearchBarProps {
  search: ReturnType<typeof useMapSearch>;
  currentCity: string;
  showMinigameModal: boolean;
  showBusPlanner: boolean;
  onTogglePlanner: () => void;
  handleClear: () => void;
}

export function HomeSearchBar({
  search, currentCity, showMinigameModal, showBusPlanner, onTogglePlanner, handleClear,
}: HomeSearchBarProps) {
  const {
    searchQuery, searchContainerRef, suggestions, suggestionsLoading, suggestionsError,
    showSuggestions, dismissSearchSuggestions, selectBuslineSearchResult,
  } = search;

  return (
    <div ref={searchContainerRef} className="map-search-surface relative flex h-12 w-full min-w-0 items-center rounded-2xl border border-m3-outline-variant/80 bg-m3-surface shadow-lg pointer-events-auto focus-within:border-m3-primary focus-within:ring-2 focus-within:ring-m3-primary/20 md:max-w-[360px] md:flex-1">

      {/* Search Lead Icon */}
      <div className="flex items-center justify-center pl-4 pr-1.5 shrink-0 text-m3-primary">
        <Search className="w-4.5 h-4.5" />
      </div>

      {/* Input Field Area */}
      <div className="flex-1 flex items-center overflow-hidden h-full pl-1 pr-1.5 gap-1">
        <MapSearchInput search={search}
          placeholder="搜索城市、线路或站点"
          className="h-full min-w-0 flex-1 border-none bg-transparent text-base font-medium text-slate-800 outline-none placeholder:text-[#66768D] md:text-sm"
          role="combobox"
          aria-label="搜索全国已收录的城市、公交线路或站点"
          enterKeyHint="search"
          aria-autocomplete="list"
          aria-expanded={showSuggestions}
          aria-controls="search-suggestions"
        />
        {searchQuery && (
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={() => handleClear()}
            className="w-8 justify-center shrink-0 h-full flex items-center text-[#66768D] hover:text-slate-800"
            aria-label="清空搜索" title="清空搜索"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <SearchScopeButton search={search} currentCity={currentCity} />
      </div>

      {!showMinigameModal && <button type="button" aria-label="公交线路规划 Beta" title="公交线路规划 Beta" aria-pressed={showBusPlanner}
        onClick={() => {
          dismissSearchSuggestions();
          onTogglePlanner();
        }}
        className={`mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${showBusPlanner ? 'bg-m3-primary text-white' : 'bg-m3-primary-container/70 text-m3-primary hover:bg-m3-primary-container'}`}>
        <Route className="h-4.5 w-4.5" />
      </button>}

      {/* Suggestions Dropdown - Material 3 Floating Card */}
      <AnimatePresence>
        {showSuggestions && searchQuery.trim().length > 0 && (
          <motion.div
            id="search-suggestions" role="listbox" aria-busy={suggestionsLoading}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', damping: 20, stiffness: 280 }}
            className="busline-search-suggestions absolute inset-x-0 bottom-[calc(100%+8px)] z-50 overflow-y-auto overscroll-contain rounded-2xl border border-m3-outline-variant/70 bg-m3-surface p-1.5 shadow-xl pointer-events-auto md:top-[calc(100%+8px)] md:bottom-auto md:max-h-[22rem]"
          >
            {suggestionsLoading && <p role="status" className="px-5 py-3 text-xs text-slate-500">正在查找…</p>}
            {!suggestionsLoading && suggestions.length === 0 && <p role="status" className="px-5 py-3 text-xs text-slate-500">{suggestionsError || '已收录数据中暂无匹配线路或站点。'}</p>}
            {suggestions.map((tip, idx) => (
              <button
                key={tip.type + ':' + (tip.city || '') + ':' + tip.name + ':' + (tip.type === 'busline' ? (tip.id || tip.line?.id || idx) : tip.type === 'busstop' ? tip.location.join(',') : tip.city)}
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={e => e.preventDefault()}
                onClick={() => selectBuslineSearchResult(tip)}
                className="w-full rounded-xl px-3 py-2.5 text-left hover:bg-m3-primary/8 transition-colors flex flex-col gap-0.5 relative"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`truncate text-sm font-semibold ${tip.type === 'busline' && (tip.suspended || tip.line?.suspended) ? 'text-slate-400' : 'text-slate-800'}`}>{tip.name}</span>
                  {tip.type === 'city' ? (
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">城市</span>
                  ) : tip.type === 'busstop' ? (
                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">站点</span>
                  ) : (tip.suspended || tip.line?.suspended) ? (
                    <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-600">停运</span>
                  ) : (
                    <span className="shrink-0 rounded-full bg-m3-primary-container px-2 py-0.5 text-[11px] font-bold text-m3-on-primary-container">线路</span>
                  )}
                  {tip.type !== 'city' && tip.city && (
                    <span className="ml-auto shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      {tip.city.replace(/(?:特别行政区|自治州|地区|盟|市)$/, '')}
                    </span>
                  )}
                  {tip.type === 'busline' && tip.line?.isUserSubmitted && (
                    <span className="px-1.5 py-0.5 rounded-full bg-m3-tertiary-container text-[10px] font-bold text-m3-on-tertiary-container border border-m3-outline/10 whitespace-nowrap">
                      用户
                    </span>
                  )}
                </div>
                <span className="truncate text-xs text-m3-secondary">
                  {tip.type === 'city'
                    ? `${tip.lineCount.toLocaleString()} 条线路 · ${tip.stopCount.toLocaleString()} 个站点 · 点击跳转`
                    : tip.type === 'busstop'
                      ? (tip.sampleLines ? `途经 ${tip.sampleLines}${tip.lineCount && tip.lineCount > 5 ? ` 等 ${tip.lineCount} 条线路` : ''}` : tip.city)
                      : [tip.startStop && tip.endStop ? `${tip.startStop} → ${tip.endStop}` : '', tip.stime && tip.etime ? `${tip.stime}–${tip.etime}` : ''].filter(Boolean).join(' · ') || tip.city}
                </span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
