import type { ComponentProps } from 'react';
import type { useMapSearch } from './useMapSearch';

type Search = ReturnType<typeof useMapSearch>;

export function MapSearchInput({ search, ...props }: { search: Search } &
  Pick<ComponentProps<'input'>, 'placeholder' | 'className' | 'aria-label' | 'role' | 'aria-autocomplete' |
    'aria-controls' | 'aria-expanded' | 'enterKeyHint'>) {
  const {
    searchQuery, searchActiveRef, searchComposingRef, suggestions, suggestionsLoading, showSuggestions,
    startSearchComposition, dismissSearchSuggestions, selectBuslineSearchResult, onSearchInputChange,
  } = search;
  return (
    <input
      {...props}
      type="text"
      value={searchQuery}
      onChange={(e) => onSearchInputChange(e.target.value)}
      onFocus={() => { searchActiveRef.current = true; if (searchQuery.trim()) onSearchInputChange(searchQuery); }}
      onCompositionStart={startSearchComposition}
      onCompositionEnd={e => { searchComposingRef.current = false; onSearchInputChange(e.currentTarget.value); }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || searchComposingRef.current || e.keyCode === 229) return;
        if (e.key === 'Escape') { dismissSearchSuggestions(); return; }
        if (e.key === 'Enter') {
          if (!suggestionsLoading && suggestions.length && showSuggestions) {
            selectBuslineSearchResult(suggestions[0]);
          } else {
            onSearchInputChange(searchQuery, true);
          }
        }
      }}
    />
  );
}

export function SearchScopeButton({ search, currentCity }: { search: Search; currentCity: string }) {
  const { searchQuery, searchScope, setSearchScope, onSearchInputChange } = search;
  return (
    <button
      type="button"
      onMouseDown={e => e.preventDefault()}
      onClick={() => {
        const nextScope = searchScope === 'city' ? 'all' : 'city';
        setSearchScope(nextScope);
        if (searchQuery.trim()) onSearchInputChange(searchQuery, false, nextScope);
      }}
      title={searchScope === 'all' ? '当前：全国搜索（点击切换为本城优先）' : '当前：本城优先（点击切换为全国搜索）'}
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors ${
        searchScope === 'all'
          ? 'bg-m3-primary text-white'
          : 'bg-m3-surface-container-high text-slate-600 hover:bg-m3-primary-container hover:text-m3-on-primary-container'
      }`}
    >
      {searchScope === 'all' ? '全国' : (currentCity && currentCity !== '全国' ? currentCity.replace(/(?:特别行政区|自治州|地区|盟|市)$/, '') : '全国')}
    </button>
  );
}
