import { updateDrawingDraft } from '../../utils/drawingImport';
import { restoreLoopArrival } from '../editor/routeWorkspace';
import { useMaintenance } from '../../components/MaintenanceGate';
import React, { Suspense, lazy } from 'react';
import { STOP_TYPE_LABELS, normalizeStopType } from '../../utils/cityDatasetV2';
import { visibleStopName } from '../../utils/hailStop';
import {
  AlertTriangle,
  BoxSelect,
  Bus,
  Edit3,
  Eye,
  Gamepad2,
  List,
  Loader2,
  MapPin,
  Minus,
  Navigation,
  Plus,
  UserRound,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { CityExplorePill } from '../../components/CityExplorePill';
import { CityOverviewLayer } from '../../components/CityOverviewLayer';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { lazyPanel } from '../../components/lazyPanel';
import { NearbyRoutes } from '../../components/NearbyRoutes';
import { directionKey, directionLabel } from '../../components/useRouteDirections';
import { ViewportTransitLayer, type ViewportTransitSelection } from '../../components/ViewportTransitLayer';
import type { BusLine } from '../../types';
import type { AMapMap } from '../../types/amap';
import { getLatLng } from '../../utils/mapGeometry';
import { isClosedDrawing, type DrawnEdge, type DrawnNode } from '../../utils/routeDrawingGraph';
import { sharedCityDataEnabled } from '../../utils/sharedCityClient';
import type { EditorTab } from '../editor/RouteEditPanel';
import type { useEditorSession } from '../editor/useEditorSession';
import { AppModals } from './AppModals';
import { HomeSearchBar } from './HomeSearchBar';
import { t } from './mapConfig';
import { MapControls } from './MapControls';
import { RailshotPromo } from './RailshotPromo';
import { MapSelectionCard } from './MapSelectionCard';
import { StationCoverageCard } from './StationCoverageCard';
import type { useAccountAndModals } from './useAccountAndModals';
import type { useCityDataState } from './useCityDataState';
import type { useCityExplore } from './useCityExplore';
import type { useMapPreferences } from './useMapPreferences';
import type { useMapSearch } from './useMapSearch';
import { useRouteHoverPreview } from './useRouteHoverPreview';
import type { useRouteSelection } from './useRouteSelection';
import type { useStationCoverage } from './useStationCoverage';

const BusPlanner = lazyPanel('公交规划', async () => (await import('../../components/BusPlanner')).BusPlanner);
const RouteEditPanel = lazyPanel('线路工作区', async () => (await import('../editor/RouteEditPanel')).RouteEditPanel);
const CityExplorePanel = lazyPanel('城市探索', async () => (await import('../../components/CityExplorePanel')).CityExplorePanel);
const ExploreTransitLayer = lazyPanel('城市线网', async () => (await import('../../components/ExploreTransitLayer')).ExploreTransitLayer);
const GeometryDebugPanel = lazy(async () => ({ default: (await import('../../components/GeometryDebugPanel')).GeometryDebugPanel }));
const DrawingTools = lazy(async () => ({ default: (await import('../editor/DrawingTools')).DrawingTools }));
const EditorMapPick = lazy(async () => ({ default: (await import('../editor/EditorMapPick')).EditorMapPick }));
const EditorSearchBar = lazy(async () => ({ default: (await import('../editor/EditorSearchBar')).EditorSearchBar }));
const EditorStopList = lazy(async () => ({ default: (await import('../editor/EditorStopList')).EditorStopList }));
const RouteFamilyWindow = lazy(async () => ({ default: (await import('./RouteFamilyWindow')).RouteFamilyWindow }));

export interface MapOverlaysLayoutVM {
  mapInstance: AMapMap | null;
  mapRef: React.MutableRefObject<AMapMap | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  mapDockRef: React.RefObject<HTMLElement | null>;
  editorPage: boolean;
  gamePage: boolean;
  reviewing: boolean;
  foregroundTransit: boolean;
  lineThickness: 'thick' | 'thin';
  routeEditorEnabled: boolean;
  drawingOverlays: React.ReactNode;
}

export interface MapOverlaysSessionVM {
  editorTab: EditorTab;
  setEditorTab: React.Dispatch<React.SetStateAction<EditorTab>>;
  isDrawingMode: boolean;
  isDrawingModeRef: React.MutableRefObject<boolean>;
  isAnswering: boolean;
  showMinigameModal: boolean;
  isMinigameActiveRef: React.MutableRefObject<boolean>;
  drawnPoints: DrawnNode[];
  activeBusLine: any | null;
  boxSelectedStops: any[];
  setBoxSelectedStops: React.Dispatch<React.SetStateAction<any[]>>;
  stationConnectivityCard: any;
  setStationConnectivityCard: any;
}

export interface MapOverlaysRefsVM {
  searchVersionRef: React.MutableRefObject<number>;
  viewportSelectionRef: React.MutableRefObject<ViewportTransitSelection | null>;
  fetchedLinesCache: React.MutableRefObject<Map<string, BusLine>>;
  stopCountCacheRef: React.MutableRefObject<Map<string, number>>;
}

export interface MapOverlaysFeaturesVM {
  prefs: ReturnType<typeof useMapPreferences>;
  modals: ReturnType<typeof useAccountAndModals>;
  cityData: ReturnType<typeof useCityDataState>;
  routeSel: ReturnType<typeof useRouteSelection>;
  coverage: ReturnType<typeof useStationCoverage>;
  explore: ReturnType<typeof useCityExplore>;
  enterExplore: (cityName: string) => void;
  search: ReturnType<typeof useMapSearch>;
  editor: ReturnType<typeof useEditorSession>;
}

export interface MapOverlaysAccountVM {
  gameAccount: any;
  setGameAccount: (account: any) => void;
  gameAccessToken: string;
  setGameAccessToken: (token: string) => void;
  gameAuthLoading: boolean;
  setGameAuthLoading: (loading: boolean) => void;
}

export interface MapOverlaysProps {
  layout: MapOverlaysLayoutVM;
  session: MapOverlaysSessionVM;
  refs: MapOverlaysRefsVM;
  features: MapOverlaysFeaturesVM;
  account: MapOverlaysAccountVM;
}

export function MapOverlays({ layout, session, refs, features, account }: MapOverlaysProps) {
  const { blocked } = useMaintenance();
  const { previewHoverRoute, clearHoverRoute } = useRouteHoverPreview(layout.mapInstance, refs.fetchedLinesCache);
  const {
    mapInstance,
    mapRef,
    containerRef,
    mapDockRef,
    editorPage,
    gamePage,
    reviewing,
    foregroundTransit,
    lineThickness,
    routeEditorEnabled,
    drawingOverlays,
  } = layout;
  const {
    editorTab,
    setEditorTab,
    isDrawingMode,
    isDrawingModeRef,
    isAnswering,
    showMinigameModal,
    isMinigameActiveRef,
    drawnPoints,
    activeBusLine,
    boxSelectedStops,
    setBoxSelectedStops,
    stationConnectivityCard,
    setStationConnectivityCard,
  } = session;
  const {
    searchVersionRef,
    viewportSelectionRef,
    fetchedLinesCache,
    stopCountCacheRef,
  } = refs;
  const {
    prefs,
    modals,
    cityData,
    routeSel,
    coverage,
    explore,
    enterExplore,
    search,
    editor,
  } = features;
  const {
    gameAccount,
    setGameAccount,
    gameAccessToken,
    setGameAccessToken,
    gameAuthLoading,
    setGameAuthLoading,
  } = account;

  const geometryDebug = import.meta.env.DEV && typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).has('debugGeometry');
  const isEditorDeleted = editor.editorLineStatus === 'deleted';

  const drawnStopCount = isDrawingMode && !isEditorDeleted ? drawnPoints.filter(point => point.isStop).length : 0;
  const includesArrival = drawnStopCount >= 2 && isClosedDrawing(drawnPoints, editor.drawnEdges);
  const renderDirectionStops = (line: BusLine & { buslineOnly?: boolean }) => (
    <div className="relative flex flex-col pl-1">
      <div className="absolute left-[9.5px] top-4 bottom-4 w-0.5 bg-m3-primary-container" />
      {(line.via_stops || []).map((stop, idx) => {
        const isSelected = routeSel.selectedStop?.name === stop.name;
        const count = stopCountCacheRef.current.get(`${stop.location.lng},${stop.location.lat}`) || 0;
        const iconColor = cityData.getStopColor(count, '#346DB3');
        return (
          <button
            type="button"
            key={idx}
            className="flex items-center min-h-9 gap-3 py-1.5 relative cursor-pointer group rounded-lg text-left hover:bg-m3-surface-container-low px-1 -mx-1 transition-colors aria-current:bg-m3-primary-container/50"
            aria-current={isSelected ? "location" : undefined}
            onClick={async () => {
              if (!mapRef.current) return;
              routeSel.closeActiveLine();
              mapRef.current.setCenter([stop.location.lng, stop.location.lat]);
              mapRef.current.setZoom(17);
              routeSel.setSelectionPos([stop.location.lng, stop.location.lat]);
              routeSel.setSelectedStop({
                name: stop.name,
                address: t('loadingDetails'),
                lines: [],
                city: cityData.currentCity,
              });
              const details = await routeSel.fetchStopDetails(
                stop.name,
                [stop.location.lng, stop.location.lat],
                line.city || cityData.currentCity,
                line.buslineOnly ? line : undefined,
              );
              if (details) {
                routeSel.setSelectedStop({ ...details, city: cityData.currentCity });
              } else {
                routeSel.setSelectedStop({
                  name: stop.name,
                  address: '',
                  lines: [line.name.split('(')[0]],
                  city: cityData.currentCity,
                  isBusStop: true,
                });
              }
            }}
          >
            <div className="flex items-center shrink-0">
              <div
                className="w-[13px] h-[13px] rounded-full border-2 border-white shadow-xs z-10"
                style={{ backgroundColor: iconColor, boxShadow: `0 0 0 1px ${iconColor}4D` }}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                {(() => {
                  const st = normalizeStopType(stop.stopType);
                  const displayName = visibleStopName(stop.name, st);
                  return (
                    <>
                      {displayName ? (
                        <span className={`min-w-0 text-sm font-medium leading-snug break-words ${isSelected ? 'text-m3-primary font-bold' : 'text-slate-700 group-hover:text-m3-primary'}`}>
                          {displayName}
                        </span>
                      ) : null}
                      {st === 'timed' && (
                        <span className="shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">{STOP_TYPE_LABELS.timed}</span>
                      )}
                      {st === 'hail' && (
                        <span className="shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold bg-teal-100 text-teal-800 border border-teal-200">{STOP_TYPE_LABELS.hail}</span>
                      )}
                    </>
                  );
                })()}
              </div>
              {stop.timedNote ? (
                <p className="text-[10px] text-amber-700/90 leading-tight truncate mt-0.5">{stop.timedNote}</p>
              ) : null}
            </div>
          </button>
        );
      })}
    </div>
  );

  const editorTools = isDrawingMode && (
    <Suspense fallback={null}>
      <DrawingTools
        editorLineStatus={editor.editorLineStatus}
        setEditorLineStatus={editor.setEditorLineStatus}
        drawingSubMode={editor.drawingSubMode}
        setDrawingSubMode={editor.setDrawingSubMode}
        pointCount={drawnPoints.length}
        edgeCount={editor.drawnEdges.length}
        selectedPointIdx={editor.selectedPointIdx}
        selectedEdgeId={editor.selectedEdgeId}
        isSelectedStop={editor.selectedPointIdx !== null && Boolean(drawnPoints[editor.selectedPointIdx]?.isStop)}
        canUndo={Boolean(editor.undoStack.length)}
        canRedo={Boolean(editor.redoStack.length)}
        hasExistingDirection={Boolean(editor.editorTarget?.target || editor.editorTarget?.draft?.missingTarget)}
        wasSuspended={Boolean(editor.editorTarget?.line.suspended)}
        handleAddStopAtSelected={editor.handleAddStopAtSelected}
        handleClearStopAtIndex={editor.handleClearStopAtIndex}
        handleDeleteDrawingEdge={editor.handleDeleteDrawingEdge}
        handleDeletePointAtIndex={editor.handleDeletePointAtIndex}
        handleUndo={editor.handleUndo}
        handleRedo={editor.handleRedo}
        openNoticeManually={editor.openNoticeManually}
        handleOpenSubmitDialog={editor.handleOpenSubmitDialog}
        editorSubmitting={editor.editorSubmitting}
        showExitConfirm={editor.showExitConfirm}
        setShowExitConfirm={editor.setShowExitConfirm}
        onDiscard={() => { if (editor.activeWorkspace) editor.removeWorkspaceLine(editor.activeWorkspace); else editor.endEditorDrawing(); }}
        endEditorDrawing={editor.endEditorDrawing}
      />
    </Suspense>
  );

  return (
    <div
      className={'busline-map flex h-dvh w-full flex-col overflow-hidden bg-m3-surface-container-low font-sans text-slate-900 relative selection:bg-m3-primary/20' + (editorPage ? ' editor-workspace' : '')}
      data-editor-family={editorPage && !reviewing && !editor.workspaceCollapsed ? 'true' : undefined}
      data-editor-state={editorPage ? reviewing ? 'review' : isDrawingMode ? 'editing' : gameAccount ? 'ready' : 'guest' : undefined}
    >
      {geometryDebug && mapInstance && (
        <Suspense fallback={null}>
          <GeometryDebugPanel map={mapInstance} />
        </Suspense>
      )}

      <AnimatePresence>
        {(modals.mapStartupError || modals.apiErrorNotification) && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            className="fixed top-5 left-1/2 -translate-x-1/2 z-[150] max-w-md w-[92vw] bg-amber-600 text-white p-3 sm:p-3.5 rounded-2xl shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 border border-amber-400/50 pointer-events-auto"
          >
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <AlertTriangle className="w-5 h-5 shrink-0 text-amber-200" />
              <span className="text-sm font-semibold leading-5">{modals.mapStartupError || modals.apiErrorNotification}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                aria-label="关闭提示"
                onClick={() => { if (modals.mapStartupError) modals.setMapStartupError(null); else modals.setApiErrorNotification(null); }}
                className="p-1 hover:bg-white/20 rounded-lg transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ErrorBoundary variant="panel" name="公交规划">
        <AnimatePresence>
          {routeSel.showBusPlanner && (
            <BusPlanner
              mapSelection={routeSel.plannerMapSelection}
              searchServices={null}
              onDetailSelection={routeSel.setPlannerMapSelection}
              onDiscard={routeSel.clearBusPlan}
              onClose={() => { routeSel.setShowBusPlanner(false); routeSel.clearBusPlan(); }}
              currentCity={cityData.currentCity}
              onMapPick={routeSel.setPlannerStopPicker}
              onPreload={routeSel.setPlannerPreloading}
              showDetails={modals.isAdminVerified}
              disabled={cityData.isSearching || cityData.loading || showMinigameModal || isDrawingMode}
              onSearchStart={() => { routeSel.plannerSearchVersionRef.current = searchVersionRef.current; }}
              onClear={() => {
                if (isMinigameActiveRef.current || isDrawingModeRef.current || routeSel.plannerSearchVersionRef.current !== searchVersionRef.current) {
                  throw new Error('地图状态已改变，请重新规划。');
                }
                routeSel.handleClear();
                routeSel.plannerSearchVersionRef.current = searchVersionRef.current;
              }}
              onDraw={routeSel.drawBusPlan}
            />
          )}
        </AnimatePresence>
      </ErrorBoundary>

      <header
        ref={mapDockRef}
        className={`busline-map-dock map-home-controls fixed inset-x-0 px-3 pointer-events-none md:top-0 md:px-4 md:pt-5 ${editorPage || explore.exploreCity ? 'hidden' : search.showSuggestions ? 'z-[80]' : 'z-[60] md:z-20'}`}
      >
        {!isAnswering && !isDrawingMode && (
          <div className="flex w-full flex-col gap-1.5 md:h-[46px] md:flex-row md:items-center md:justify-between md:gap-2">
            <HomeSearchBar
              search={search}
              currentCity={cityData.currentCity}
              handleClear={routeSel.handleClear}
              showMinigameModal={showMinigameModal}
              showBusPlanner={routeSel.showBusPlanner}
              onTogglePlanner={() => {
                if (!routeSel.showBusPlanner && blocked('planner')) return;
                routeSel.setShowBusPlanner(!routeSel.showBusPlanner);
                if (routeSel.showBusPlanner) routeSel.clearBusPlan();
              }}
            />
            <div className="map-quick-actions flex min-h-11 w-full flex-wrap items-center justify-evenly gap-1 rounded-[1.25rem] border border-m3-outline-variant/40 bg-m3-surface/96 px-2 py-0.5 shadow-md backdrop-blur-xl pointer-events-auto md:mr-[58px] md:min-h-0 md:w-auto md:shrink-0 md:justify-start md:gap-1.5 md:border-0 md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none md:pointer-events-none">
              {routeEditorEnabled && !editorPage && (
                <a
                  aria-label="绘制"
                  title="绘制"
                  className="workspace-control pointer-events-auto grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full bg-m3-primary-container text-m3-on-primary-container hover:bg-[#c8dffd]"
                  href="/edit/"
                  onClick={event => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                    event.preventDefault();
                    editor.enterEditor('/edit/');
                  }}
                >
                  <Edit3 size={18} />
                </a>
              )}
              <a
                href="/game"
                className="workspace-control pointer-events-auto inline-flex h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-m3-primary px-3.5 text-[12px] font-extrabold text-white transition hover:bg-[#285489] active:scale-95 md:gap-2 md:px-4 md:text-[13px]"
              >
                <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                巴士猜线
              </a>
              <button
                type="button"
                onClick={modals.openSignIn}
                className="flex min-h-[42px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold text-m3-primary md:hidden"
              >
                <UserRound className="h-4.5 w-4.5" aria-hidden="true" /> 我的
              </button>
            </div>
          </div>
        )}
      </header>

      <AnimatePresence>
        {!editorPage && !gamePage && !explore.exploreCity && !isDrawingMode && !routeSel.showBusPlanner && !showMinigameModal && !isAnswering && !activeBusLine && routeSel.viewportDetailReady && explore.matchedExploreCity && (
          <CityExplorePill city={explore.matchedExploreCity} onEnter={() => !blocked('explore') && enterExplore(explore.matchedExploreCity!)} />
        )}
      </AnimatePresence>

      <ErrorBoundary variant="panel" name="城市探索">
        <AnimatePresence>
          {!editorPage && explore.exploreCity && (
            <CityExplorePanel {...explore.panel} city={explore.exploreCity} onOpenContributor={modals.setContributorId} />
          )}
        </AnimatePresence>
      </ErrorBoundary>

      {!editorPage && !explore.exploreCity && cityData.nearbyPanel && !routeSel.plannerMapMode && !showMinigameModal && !activeBusLine && !routeSel.selectedStop && (
        <NearbyRoutes
          state={cityData.nearbyPanel}
          onClose={() => {
            cityData.locationRequestRef.current++;
            cityData.nearbyRequestRef.current?.abort();
            cityData.setNearbyPanel(null);
          }}
          onRetry={cityData.handleLocate}
          onSelect={({ city, line }) => void routeSel.handleManualSearch({ name: line.name, routeId: line.id, sourceCity: city, type: 'busline' })}
        />
      )}

      {editorPage && (
        <ErrorBoundary variant="panel" name="线路工作区">
          <RouteEditPanel directionReference={editor.editorTarget?.directionReference}
          map={mapInstance}
          importCity={cityData.currentCity}
          onExportLine={async draft => {
            if (!editor.workspaceReady || editor.isRoutingRef.current || editor.editorSubmitting || editor.editorLineLoading)
              throw Error('请等待当前操作完成。');
            const fresh = editor.saveActiveWorkspace();
            const source = fresh?.localId === draft.localId ? fresh : draft;
            const { downloadDrawingCsv } = await import('../../utils/drawingCsv');
            await downloadDrawingCsv(restoreLoopArrival(source));
          }}
          onImportLines={(rows, replaceId) => {
            if (!editor.workspaceReady || editor.isRoutingRef.current || editor.editorSubmitting || editor.editorLineLoading) {
              throw Error('请等待当前操作完成。');
            }
            const fresh = editor.saveActiveWorkspace();
            if (replaceId) {
              const source = fresh?.localId === replaceId ? fresh : editor.workspaceRows.find(row => row.localId === replaceId);
              if (!source || rows.length !== 1) throw Error('原方向已变更，请重新导入。');
              const updated = updateDrawingDraft(source, rows[0]);
              editor.endEditorDrawing();
              editor.branchToOpen.current = replaceId;
              editor.setEditorDrafts(current => current.map(row => row.localId === replaceId ? updated : row));
              return;
            }
            editor.branchToOpen.current = rows[0].localId;
            editor.setEditorDrafts(current => [...current, ...rows]);
          }}
          collapsed={editor.workspaceCollapsed}
          onToggleWorkspace={() => {
            editor.closeDrawingMenu();
            editor.setEditorPick(undefined);
            editor.setWorkspaceCollapsed(value => !value);
          }}
          signedIn={Boolean(gameAccount)}
          loading={gameAuthLoading}
          onSignIn={modals.openSignIn}
          onBack={() => { editor.saveActiveWorkspace(); editor.exitEditor(); }}
          onDraw={editor.beginWorkspaceLine}
          version={editor.editorVersion}
          tab={editorTab}
          onTab={setEditorTab}
          onComparison={pair => { editor.setReviewComparison(pair); editor.setReviewView('both'); }}
          showStops={editor.editorStopsOpen}
          onShowStops={editor.setEditorStopsOpen}
          stopCount={drawnStopCount + Number(includesArrival)}
          stopList={
            <Suspense fallback={null}>
              <EditorStopList
                key={editor.editorTarget?.draft?.localId}
                drawnPoints={drawnPoints}
                drawnEdges={editor.drawnEdges as DrawnEdge[]}
                reference={editor.editorTarget?.directionReference}
                selectedPointIdx={editor.selectedPointIdx}
                reversePending={editor.reversePending}
                pendingPlatforms={editor.pendingPlatforms}
                onSwap={editor.swapEditorStops}
                resolvePlatform={editor.resolvePlatform}
                handleClearStopAtIndex={editor.handleClearStopAtIndex}
                handleDeletePointAtIndex={editor.handleDeletePointAtIndex}
                onFocus={(index, zoom) => {
                  const point = drawnPoints[index];
                  if (!zoom) editor.setSelectedEdgeId(null);
                  editor.setSelectedPointIdx(index);
                  if (zoom) mapInstance?.setZoomAndCenter(zoom, [point.lng, point.lat]);
                  else mapInstance?.setCenter([point.lng, point.lat]);
                }}
                onRename={index => {
                  editor.setSelectedEdgeId(null);
                  editor.setSelectedPointIdx(index);
                  editor.editStopName(index);
                }}
                onConfirmDirection={() => {
                  editor.setEditorTarget(target => {
                    const draft = target?.draft;
                    if (!target || !draft?.workspace) return target;
                    return { ...target, draft: { ...draft, workspace: { ...draft.workspace, reversePending: false } } };
                  });
                }}
              />
            </Suspense>
          }
          editing={isDrawingMode}
          editorName={editor.submitLineName}
          familyName={editor.editorFamilyName}
          accountName={gameAccount?.displayName}
          mapReady={Boolean(mapInstance) && editor.workspaceReady}
          linkedRouteName={editor.editQuery.get('name')}
          accountId={gameAccount?.id}
          onEditDraft={editor.openWorkspaceDraft}
          onDeselectDraft={() => {
            if (editor.isRoutingRef.current || editor.editorSubmitting || editor.editorLineLoading) return;
            editor.saveActiveWorkspace();
            editor.cancelStationMove();
            editor.setDrawingMenu(undefined);
            editor.setSelectedEdgeId(null);
            editor.endEditorDrawing();
          }}
          drafts={editor.workspaceRows}
          activeDraftId={editor.activeWorkspace}
          workspaceSteps={editor.workspaceSteps}
          workspaceBlocked={editor.workspaceBlocked}
          readyCount={editor.readyWorkspaceRows.length + editor.stationDrafts.length}
          onMoveStep={editor.moveWorkspaceStep}
          onEditStation={draft => { editor.setStationDraftToEdit(draft); editor.setStationRename(draft.station); }}
          onRemoveStation={id => editor.setStationDrafts(drafts => drafts.filter(draft => draft.localId !== id))}
          submitting={editor.editorSubmitting}
          submitNotice={[editor.storageWarning, editor.editorSubmitNotice].filter(Boolean).join(' ')}
          onSubmitDrafts={editor.sendEditorDrafts}
          onLocateIssue={editor.locateDraftIssue}
          onEditInfo={draft => editor.openWorkspaceDraft(draft, true)}
          onBranchDraft={editor.branchWorkspaceLine}
          onRemoveDraft={editor.removeWorkspaceLine}
          onPreviewDrafts={editor.setDraftPreviews}
          onOpenDirection={direction => void editor.openWorkspaceDirection(direction)}
          directions={editor.editorFamilyName && (editor.editorDirections.error || !editor.editorDirections.directions ||
            editor.editorDirections.directions.some(direction => !editor.editedDraft(direction) &&
              !editor.workspaceRows.some(row => row.workspace?.siblings?.some(s => s.line.id === direction.id)))) && (
            <div className="space-y-2 border-t border-m3-outline-variant pt-2">
              <h3 className="truncate text-xs font-bold text-m3-secondary">{editor.editorFamilyName} · 可添加方向</h3>
              {editor.editorDirections.error && (
                <button type="button" className="text-xs font-semibold text-m3-primary" onClick={editor.editorDirections.retry}>
                  重新读取方向
                </button>
              )}
              {!editor.editorDirections.directions && !editor.editorDirections.error && (
                <p role="status" className="text-xs">正在读取方向…</p>
              )}
              {editor.editorDirections.directions?.filter(direction => !editor.editedDraft(direction) &&
                !editor.workspaceRows.some(row => row.workspace?.siblings?.some(s => s.line.id === direction.id))).map(direction => (
                <button
                  type="button"
                  key={directionKey(direction)}
                  className="editor-order workspace-control"
                  disabled={editor.editorLineLoading || editor.editorSubmitting || !mapInstance}
                  onClick={() => void editor.openWorkspaceDirection(direction)}
                >
                  <span className="min-w-0 break-words font-semibold">{directionLabel(direction)}</span>
                  <Plus size={14} className="shrink-0" />
                </button>
              ))}
            </div>
          )}
        />
        </ErrorBoundary>
      )}

      {editorPage && editor.editorLineLoading && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-m3-surface/45 backdrop-blur-md pointer-events-auto" role="status" aria-label="加载中">
          <Loader2 className="h-8 w-8 animate-spin text-m3-primary" />
        </div>
      )}

      {!editorPage && cityData.cityDataNotice && !cityData.isSearching && (
        <div role="status" className="absolute top-24 left-4 sm:left-6 z-30 max-w-sm rounded-2xl bg-m3-surface/95 border border-m3-outline-variant/40 p-4 shadow-lg flex items-center gap-3">
          <div className="text-xs text-slate-600">
            <p className="font-bold text-slate-800 mb-1">{cityData.cityDataNotice}</p>
            本站暂未收录该城市的公交线路。
          </div>
          <button type="button" aria-label="关闭城市数据提示" onClick={() => cityData.setCityDataNotice(null)} className="text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <main className={`fixed overflow-hidden bg-m3-surface transition-[top,right,bottom,left,border-radius,box-shadow] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        editorPage
          ? 'editor-map-frame'
          : explore.exploreCity
            ? 'top-3 right-3 bottom-[calc(54dvh+0.75rem)] left-3 md:top-3.5 md:right-3.5 md:bottom-3.5 md:left-[380px] rounded-[22px] border border-m3-outline-variant/80 shadow-[0_14px_40px_-10px_rgba(22,39,67,0.20)]'
            : 'top-0 right-0 bottom-0 left-0 rounded-none border-0 shadow-none'
      }`}>
        <div className="relative w-full h-full">
          <CityOverviewLayer
            map={mapInstance}
            enabled={!reviewing && !showMinigameModal && !explore.exploreCity}
            detailReady={routeSel.viewportDetailReady}
            subdued={foregroundTransit}
            monochrome={!editorPage && prefs.lineColorMode === 'single'}
            visibleCategories={editorPage ? null : prefs.visibleCategories}
          />
          <ViewportTransitLayer
            map={mapInstance}
            editorPage={editorPage}
            enabled={!reviewing && !explore.exploreCity && sharedCityDataEnabled && !showMinigameModal}
            suspendNeighborPrefetch={routeSel.plannerPreloading}
            stationMode={editorPage ? 'detail' : prefs.stationMode}
            thick={lineThickness === 'thick'}
            lineColorMode={editorPage ? 'category' : prefs.lineColorMode}
            visibleCategories={editorPage ? null : prefs.visibleCategories}
            stationLineStats={cityData.stationLineStats}
            subdued={foregroundTransit || cityData.hasLocalRoutes}
            blocked={cityData.viewportLineBlocked}
            selection={viewportSelectionRef}
            onDetailReady={routeSel.setViewportDetailReady}
          />
          {!editorPage && explore.exploreCity && explore.exploreDataset && (
            <ExploreTransitLayer
              onClose={explore.exitExplore}
              map={mapInstance}
              enabled
              lines={explore.exploreDataset.lines}
              groups={explore.exploreGroups}
              view={explore.exploreView}
              visibleGroupIds={explore.exploreVisibleGroups}
              selectedLine={explore.exploreSelectedLine}
              minute={explore.exploreMinute}
              thin={lineThickness === 'thin'}
            />
          )}
          <div
            ref={containerRef}
            data-moving-station={editor.isMovingStation}
            className={`w-full h-full bg-white shadow-inner ${editorPage ? 'overflow-hidden rounded-2xl' : ''}`}
            id="busline-map-container"
          />
          {editorPage && !reviewing && editor.editorPick && containerRef.current && (
            <Suspense fallback={null}>
              <EditorMapPick
                pick={editor.editorPick}
                width={containerRef.current.clientWidth}
                height={containerRef.current.clientHeight}
                close={() => editor.setEditorPick(undefined)}
                addStation={station => {
                  editor.setEditorPick(undefined);
                  if (!gameAccount) { modals.openSignIn(); return; }
                  if (editor.workspaceReady) editor.addPickedStation(station);
                }}
                addRoute={route => {
                  editor.setEditorPick(undefined);
                  if (!gameAccount || editor.workspaceReady) void editor.openWorkspaceDirection(route);
                }}
              />
            </Suspense>
          )}
          {editorPage && !reviewing && (
            <Suspense fallback={null}>
              <EditorSearchBar search={search} currentCity={cityData.currentCity} />
            </Suspense>
          )}
          {editorPage && !reviewing && editorTools}
          {isDrawingMode && editor.drawingHint && (
            <div role="status" className="pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2 max-w-[90%] rounded-full bg-slate-900/88 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-md">
              {editor.drawingHint}
            </div>
          )}
          {reviewing && (
            <div className="editor-map-legend">
              {editor.reviewComparison ? (
                <>
                  <strong className="mr-2">{editor.reviewComparison.proposed?.name ?? editor.reviewComparison.old?.name ?? '待删除线路'}</strong>
                  {([['both', '叠加'], ['before', '修改前'], ['after', '修改后']] as const).map(([value, label]) => (
                    <button
                      key={value}
                      disabled={(value === 'before' && !editor.reviewComparison?.old) || (value === 'after' && !editor.reviewComparison?.proposed)}
                      aria-pressed={editor.reviewView === value}
                      className={'rounded-lg px-2 py-1.5 font-bold disabled:opacity-40 ' + (editor.reviewView === value ? 'bg-m3-primary-container' : 'bg-m3-surface-container')}
                      onClick={() => editor.setReviewView(value)}
                    >
                      {label}
                    </button>
                  ))}
                  {editor.reviewComparison.old && <span className="ml-1 text-m3-error">红色虚线 · 修改前</span>}
                  {editor.reviewComparison.proposed
                    ? <span className="ml-1 text-m3-primary">蓝色 · 修改后</span>
                    : <span className="ml-1 font-semibold text-m3-error">将删除（不存在线路）</span>}
                </>
              ) : (
                <span>从审核队列选择线路，查看变更前后的走向。</span>
              )}
            </div>
          )}
          {editorPage && mapInstance && (
            <div className="editor-zoom" role="group" aria-label="地图缩放">
              <button type="button" className="workspace-control" aria-label="放大地图" title="放大地图" onClick={() => mapInstance.zoomIn()}><Plus size={18} /></button>
              <button type="button" className="workspace-control" aria-label="缩小地图" title="缩小地图" onClick={() => mapInstance.zoomOut()}><Minus size={18} /></button>
              {!reviewing && !isDrawingMode && (
                <button type="button" className="workspace-control" aria-label="定位当前位置" title="定位当前位置" onClick={cityData.handleLocate}><Navigation size={16} /></button>
              )}
            </div>
          )}
          {routeSel.isBoxSelectMode && (
            <div
              onMouseDown={routeSel.handleBoxSelectMouseDown}
              onMouseMove={routeSel.handleBoxSelectMouseMove}
              onMouseUp={routeSel.handleBoxSelectMouseUp}
              className="absolute inset-0 z-10 cursor-crosshair select-none"
            >
              {routeSel.isBoxSelecting && routeSel.boxSelectStartPos && routeSel.boxSelectEndPos && (
                <div
                  className="absolute border-2 border-dashed border-m3-primary bg-m3-primary/10 rounded pointer-events-none"
                  style={{
                    left: Math.min(routeSel.boxSelectStartPos.x, routeSel.boxSelectEndPos.x),
                    top: Math.min(routeSel.boxSelectStartPos.y, routeSel.boxSelectEndPos.y),
                    width: Math.abs(routeSel.boxSelectEndPos.x - routeSel.boxSelectStartPos.x),
                    height: Math.abs(routeSel.boxSelectEndPos.y - routeSel.boxSelectStartPos.y),
                  }}
                />
              )}
            </div>
          )}
        </div>

        {/* Custom Drawing Mode Left Sidebar for Stations */}
        {!editorPage && isDrawingMode && drawnPoints.length > 0 && (
          <div className="absolute top-24 left-4 z-20 w-[240px] md:w-[260px] max-h-[calc(100vh-240px)] bg-slate-900/95 backdrop-blur-2xl border border-slate-700/80 text-white shadow-[0_20px_50px_rgba(0,0,0,0.4)] rounded-[24px] overflow-hidden flex flex-col pointer-events-auto border-t border-t-slate-800 animate-in fade-in slide-in-from-left-4 duration-300">
            <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/40">
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-lg bg-emerald-500 flex items-center justify-center text-white">
                  <List className="w-3.5 h-3.5" />
                </div>
                <span className="font-black text-[13px] text-slate-100 tracking-tight">站点</span>
              </div>
              <span className="text-[10px] font-black text-emerald-400 bg-emerald-950/60 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                {drawnPoints.filter(p => p.isStop).length} 站
              </span>
            </div>
            <div className="flex-1 overflow-y-auto custom-scrollbar p-2 flex flex-col gap-1.5 scroll-smooth text-slate-100">
              {(() => {
                let stopCounter = 0;
                return drawnPoints.map((pt, idx) => {
                  if (!pt.isStop) return null;
                  stopCounter++;
                  const currentStopNum = stopCounter;
                  const isSelected = editor.selectedPointIdx === idx;
                  return (
                    <div
                      key={pt.id || idx}
                      onClick={() => {
                        editor.setSelectedPointIdx(idx);
                        if (mapInstance) mapInstance.setCenter([pt.lng, pt.lat]);
                      }}
                      className={`group flex items-center justify-between p-2.5 rounded-2xl border transition-all duration-200 cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-500/10 border-emerald-500/50 shadow-sm'
                          : 'bg-slate-900/40 hover:bg-slate-800/60 border-slate-800/80 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className={`w-5 h-5 rounded-full font-black text-[10px] flex items-center justify-center shrink-0 transition-transform ${
                          isSelected
                            ? 'bg-emerald-500 text-white shadow-sm scale-110'
                            : 'bg-slate-800 text-slate-400 group-hover:bg-slate-700 group-hover:scale-105'
                        }`}>
                          {currentStopNum}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className={`text-[11px] font-black leading-tight tracking-tight truncate ${isSelected ? 'text-emerald-300' : 'text-slate-200'}`}>
                            {pt.name || `站点${currentStopNum}`}
                          </span>
                          <span className="text-[8px] text-slate-500 font-mono tracking-tighter truncate leading-none mt-0.5">
                            {pt.lng.toFixed(5)}, {pt.lat.toFixed(5)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0 pl-1">
                        {idx === 0 && drawnPoints.length >= 2 && (
                          <button
                            onClick={(e) => { e.stopPropagation(); editor.handleCloseLoop(); }}
                            className="w-6.5 h-6.5 flex items-center justify-center text-orange-400 hover:text-orange-300 hover:bg-orange-950/50 rounded-lg transition-colors"
                            title="闭合交路（创建环线）"
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="stroke-current" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
                            </svg>
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            editor.editStopName(idx);
                          }}
                          className="w-6.5 h-6.5 flex items-center justify-center text-slate-400 hover:text-emerald-400 hover:bg-slate-800 rounded-lg transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                          title="修改站点名称"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}

        {boxSelectedStops.length > 0 && (
          <div className="absolute top-24 left-4 z-40 w-[calc(100vw-32px)] md:w-[340px] max-h-[45vh] md:max-h-[calc(100vh-140px)] backdrop-blur-2xl bg-white/95 border border-slate-200/60 shadow-2xl rounded-3xl overflow-hidden flex flex-col pointer-events-auto animate-in fade-in slide-in-from-left-4 duration-300">
            <div className="p-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div onClick={() => routeSel.setIsBoxPanelCollapsed(!routeSel.isBoxPanelCollapsed)} className="flex items-center gap-2 cursor-pointer flex-1 select-none">
                <div className="w-6 h-6 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-sm shadow-blue-500/20">
                  <BoxSelect className="w-4 h-4" />
                </div>
                <span className="font-black text-xs text-slate-600 tracking-tight">统计</span>
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => setBoxSelectedStops([])} className="p-1 px-2.5 rounded-full hover:bg-slate-200/60 text-slate-400 hover:text-slate-700 text-xs font-black transition-colors">清除</button>
                <button onClick={() => routeSel.setIsBoxPanelCollapsed(!routeSel.isBoxPanelCollapsed)} className="p-1 px-2 rounded-lg bg-slate-100 hover:bg-slate-200/60 text-slate-500 text-xs font-bold transition-all">
                  {routeSel.isBoxPanelCollapsed ? '展开' : '收起'}
                </button>
              </div>
            </div>
            {!routeSel.isBoxPanelCollapsed && (
              <>
                <div className="grid grid-cols-2 divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/20 text-center py-2.5">
                  <div>
                    <span className="block text-lg font-black text-blue-600 leading-none">{routeSel.boxSelectedLines.length}</span>
                    <span className="text-[9px] font-bold text-slate-400 tracking-wider uppercase mt-1 inline-block">线路</span>
                  </div>
                  <div>
                    <span className="block text-lg font-black text-slate-800 leading-none">{routeSel.mergedSelectedStops.length}</span>
                    <span className="text-[9px] font-bold text-slate-400 tracking-wider uppercase mt-1 inline-block">站点</span>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-4">
                  <div>
                    <div className="flex items-center gap-1.5 mb-2 px-1">
                      <div className="w-1.5 h-3 bg-m3-error rounded-full" />
                      <span className="text-xs font-black text-slate-700">站点 ({routeSel.mergedSelectedStops.length})</span>
                    </div>
                    {routeSel.mergedSelectedStops.length === 0 ? (
                      <p className="text-xs text-slate-400 italic px-1 py-1.5">无站点</p>
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto custom-scrollbar pr-1">
                        {routeSel.mergedSelectedStops.map((stop: any) => (
                          <button
                            key={stop.key}
                            onClick={(e) => {
                              if (e.ctrlKey || e.metaKey) {
                                routeSel.removeBoxStops(stop.keys);
                              } else if (mapRef.current) {
                                const latlng = getLatLng(stop.location);
                                mapRef.current.setCenter(latlng);
                                mapRef.current.setZoom(17);
                                routeSel.setSelectionPos(latlng);
                              }
                            }}
                            className="w-full text-left p-2 rounded-xl border border-slate-100 bg-white hover:border-m3-error/30 hover:bg-m3-error-container/20 transition-all flex flex-col gap-0.5 shadow-sm active:scale-95 group relative"
                          >
                            <div className="flex items-center gap-1 pr-3 min-w-0">
                              <MapPin className="w-3 h-3 text-m3-error shrink-0" />
                              <span className="font-black text-[11px] text-slate-800 group-hover:text-m3-error truncate leading-none">{stop.name}</span>
                            </div>
                            <span className="text-[9px] text-slate-400 font-medium truncate w-[130px]">{stop.lines?.length || 0} 条线路</span>
                            <span
                              onClick={(e) => { e.stopPropagation(); routeSel.removeBoxStops(stop.keys); }}
                              className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-slate-100 text-slate-300 hover:text-m3-error transition-all"
                              title="移除"
                            >
                              <X className="w-3.5 h-3.5" />
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 mb-2 px-1">
                      <div className="w-1.5 h-3 bg-blue-500 rounded-full" />
                      <span className="text-xs font-black text-slate-700">线路 ({routeSel.boxSelectedLines.length})</span>
                    </div>
                    {routeSel.boxSelectedLines.length === 0 ? (
                      <p className="text-xs text-slate-400 italic px-1 py-2">所选站点内无公交线路</p>
                    ) : (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                        {routeSel.boxSelectedLines.map((lineName: string) => {
                          const info = routeSel.parseLineInfo(lineName);
                          const isUserSub = fetchedLinesCache.current.get(lineName)?.isUserSubmitted
                            || cityData.approvedUserLines.some(ul => ul.name === lineName);
                          return (
                            <div
                              key={lineName}
                              onClick={() => void routeSel.handleManualSearch({
                                name: lineName,
                                type: 'busline',
                                sourceCity: boxSelectedStops.find(stop => stop.key.startsWith('tile:') && stop.lines.includes(lineName))?.city,
                              })}
                              className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-100/50 hover:bg-slate-100 hover:border-slate-200 transition-all cursor-pointer group"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Bus className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-black text-[11px] text-slate-800 truncate block leading-none">{info.name}</span>
                                    {isUserSub && (
                                      <span className="px-1 py-0.5 rounded bg-purple-50 text-[8px] font-bold text-[#BA55D3] border border-purple-100 scale-90 origin-left">用户</span>
                                    )}
                                  </div>
                                  <span className="text-[9px] text-slate-400 font-medium truncate block mt-0.5 leading-none">
                                    {info.start !== '-' ? `${info.start} ⇌ ${info.end}` : '双向 / 环线'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {routeSel.boxSelectedLines.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void coverage.showStopConnectivity(routeSel.boxSelectedLines)}
                        disabled={coverage.coverageBusy || cityData.isSearching}
                        className="w-full mt-3 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                        查看通达度 ({routeSel.boxSelectedLines.length}条线路)
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {drawingOverlays}

        <AppModals
          t={t}
          editorPage={editorPage}
          isAnswering={isAnswering}
          exploreCity={explore.exploreCity}
          routeEditorEnabled={routeEditorEnabled}
          modals={modals}
          editor={editor}
          setLoading={cityData.setLoading}
          gameAccount={gameAccount}
          setGameAccount={setGameAccount}
          gameAccessToken={gameAccessToken}
          setGameAccessToken={setGameAccessToken}
          gameAuthLoading={gameAuthLoading}
          setGameAuthLoading={setGameAuthLoading}
        />

        <MapSelectionCard
          visible={Boolean((routeSel.selectedStop || routeSel.selectedSegmentLines) && !routeSel.routeFamily && !routeSel.plannerMapMode && !isAnswering && !stationConnectivityCard && !activeBusLine)}
          selectedStop={routeSel.selectedStop}
          topCard={routeSel.topCard}
          setTopCard={routeSel.setTopCard}
          closeStopOrSegment={routeSel.closeStopOrSegment}
          routeEditorEnabled={routeEditorEnabled}
          selectionPos={routeSel.selectionPos}
          currentCity={cityData.currentCity}
          signedIn={Boolean(gameAccount)}
          openSignIn={modals.openSignIn}
          setStationEditNotice={editor.setStationEditNotice}
          setStationRename={editor.setStationRename}
          selectedSegmentName={routeSel.selectedSegmentName}
          cardLineGroups={routeSel.cardLineGroups}
          t={t}
          isTerminalStation={cityData.isTerminalStation}
          selectedSegmentAddress={routeSel.selectedSegmentAddress}
          addressLookup={routeSel.addressLookup}
          lookupSelectionLocation={routeSel.lookupSelectionLocation}
          clearPriorityCoverage={coverage.clearPriorityCoverage}
          setConnectivityToast={modals.setConnectivityToast}
          setStationConnectivityCard={setStationConnectivityCard}
          stationEditNotice={editor.stationEditNotice}
          setRouteFamily={routeSel.setRouteFamily}
          fetchedLinesCache={fetchedLinesCache}
          approvedUserLines={cityData.approvedUserLines}
          selectBuslineSearchResult={search.selectBuslineSearchResult}
          handleManualSearch={routeSel.handleManualSearch}
          onSelectPlatform={routeSel.handleSelectPlatform}
          onHoverRoute={previewHoverRoute}
          onLeaveRoute={clearHoverRoute}
        />

        {!editorPage && !routeSel.plannerMapMode && !isAnswering && !stationConnectivityCard && routeSel.routeFamily && (
          <Suspense fallback={null}>
            <RouteFamilyWindow
              key={JSON.stringify([routeSel.routeFamily.city, routeSel.routeFamily.name, routeSel.routeFamily.initial?.id, routeSel.routeFamily.initial?.name])}
              family={routeSel.routeFamily}
              signedIn={Boolean(gameAccount)}
              onPreview={routeSel.previewRouteDirection}
              onHoverRoute={previewHoverRoute}
              onLeaveRoute={clearHoverRoute}
              renderStops={renderDirectionStops}
              onClose={routeSel.closeRouteCards}
              onBack={routeSel.selectedStop || routeSel.selectedSegmentLines ? routeSel.backFromRouteFamily : undefined}
              onSignIn={() => { routeSel.closeActiveLine(); modals.openSignIn(); }}
              onEdit={routeEditorEnabled && routeSel.routeFamily.city !== '全国'
                ? event => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                  event.preventDefault();
                  editor.enterEditor(event.currentTarget.href);
                }
                : undefined}
            />
          </Suspense>
        )}

        <StationCoverageCard
          visible={!routeSel.plannerMapMode && !isAnswering}
          stationConnectivityCard={stationConnectivityCard}
          setStationConnectivityCard={setStationConnectivityCard}
          clearPriorityCoverage={coverage.clearPriorityCoverage}
          setConnectivityToast={modals.setConnectivityToast}
          coverageBusy={coverage.coverageBusy}
          coverageActive={coverage.coverageActive}
          coverageStopCount={coverage.coverageStopCount}
          coverageRoutePlan={coverage.coverageRoutePlan}
          clearCoveragePathOverlay={coverage.clearCoveragePathOverlay}
          parseLineInfo={routeSel.parseLineInfo}
          connectivityToast={modals.connectivityToast}
          executeStationConnectivity={coverage.executeStationConnectivity}
          isSearching={cityData.isSearching}
        />

        <RailshotPromo visible={Boolean(
          mapInstance && !editorPage && !gamePage && !explore.exploreCity && !isAnswering && !showMinigameModal
          && !isDrawingMode && !routeSel.showBusPlanner && !routeSel.plannerMapMode && !routeSel.isBoxSelectMode
          && !cityData.nearbyPanel && !cityData.isSearching && !activeBusLine && !routeSel.selectedStop
          && !routeSel.selectedSegmentLines && !routeSel.routeFamily && !stationConnectivityCard && !search.showSuggestions
        )} />

        <MapControls
          visible={!editorPage && !explore.exploreCity && !isAnswering && !isDrawingMode}
          hideOnMobile={Boolean(cityData.nearbyPanel || routeSel.plannerMapMode)}
          mapMode={prefs.mapMode}
          setMapMode={prefs.setMapMode}
          stationMode={prefs.stationMode}
          setStationMode={prefs.setStationMode}
          lineColorMode={prefs.lineColorMode}
          setLineColorMode={prefs.setLineColorMode}
          visibleCategories={prefs.visibleCategories}
          setVisibleCategories={prefs.setVisibleCategories}
          handleLocate={cityData.handleLocate}
        />
      </main>
    </div>
  );
}
