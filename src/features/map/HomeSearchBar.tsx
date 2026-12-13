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
    <div ref={searchContainerRef} className="map-search-surface relative flex h-12 w-full min-w-0 items-center rounded-[1.45rem] border border-m3-outline-variant/80 bg-m3-surface/94 shadow-[0_6px_20px_-6px_rgba(22,39,67,0.16),0_1px_3px_rgba(22,39,67,0.06)] backdrop-blur-xl pointer-events-auto md:h-[46px] md:max-w-[340px] md:flex-1 md:rounded-full">

      {/* Search Lead Icon */}
      <div className="flex items-center justify-center pl-4 pr-1.5 shrink-0 text-m3-primary">
        <Search className="w-4.5 h-4.5 text-[#346DB3]" />
      </div>

      {/* Input Field Area */}
      <div className="flex-1 flex items-center overflow-hidden h-full pl-1 pr-1.5 gap-1">
        <MapSearchInput search={search}
          placeholder="搜索全国城市、线路、站点…"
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
            className="px-1 shrink-0 h-full flex items-center text-[#66768D] hover:text-slate-800"
            title="清空搜索"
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
        className={`mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${showBusPlanner ? 'bg-m3-primary text-white' : 'bg-m3-primary-container/70 text-m3-primary hover:bg-m3-primary-container'}`}>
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
            className="busline-search-suggestions absolute inset-x-0 bottom-[calc(100%+8px)] z-50 overflow-y-auto overscroll-contain rounded-[1.45rem] border border-m3-outline-variant/40 bg-m3-surface/98 py-1.5 shadow-xl backdrop-blur-2xl pointer-events-auto md:top-[calc(100%+8px)] md:bottom-auto md:max-h-[22rem]"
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
                className="w-full px-4 py-2.5 text-left hover:bg-m3-primary/8 transition-colors flex flex-col gap-0.5 relative border-b border-m3-outline-variant/15 last:border-0"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`truncate text-xs font-bold ${tip.type === 'busline' && (tip.suspended || tip.line?.suspended) ? 'text-slate-400' : 'text-slate-800'}`}>{tip.name}</span>
                  {tip.type === 'city' ? (
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-800">城市</span>
                  ) : tip.type === 'busstop' ? (
                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-800">站点</span>
                  ) : (tip.suspended || tip.line?.suspended) ? (
                    <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-bold text-slate-600">停运</span>
                  ) : (
                    <span className="shrink-0 rounded-full bg-m3-primary-container px-2 py-0.5 text-[9px] font-bold text-m3-on-primary-container">线路</span>
                  )}
                  {tip.type !== 'city' && tip.city && (
                    <span className="ml-auto shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      {tip.city.replace(/(?:特别行政区|自治州|地区|盟|市)$/, '')}
                    </span>
                  )}
                  {tip.type === 'busline' && tip.line?.isUserSubmitted && (
                    <span className="px-1.5 py-0.5 rounded-full bg-m3-tertiary-container text-[8px] font-bold text-m3-on-tertiary-container border border-m3-outline/10 whitespace-nowrap">
                      用户
                    </span>
                  )}
                </div>
                <span className="truncate text-[10px] font-medium text-slate-500">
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
