import { UploadRulesButton } from '../../components/UploadRules';
import { ROUTE_NOTE_LIMIT } from '../../utils/textLimits';
import React, { Suspense, lazy } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  BUS_CATEGORIES,
  BUS_CATEGORY_BADGE_CLASSES,
  BUS_CATEGORY_CHIP_ACTIVE_CLASSES,
  BUS_CATEGORY_DOT_CLASSES,
  BUS_CATEGORY_GUIDELINES,
  STOP_MODES,
} from '../../utils/routeTags';
import { QQGroupLink } from '../../components/QQIcon';
import { compressImageToBase64 } from '../../utils/compressImageToBase64';
import type { useEditorSession } from '../editor/useEditorSession';
import type { useAccountAndModals } from './useAccountAndModals';

const ContributorProfileDialog = lazy(async () => ({ default: (await import('../../components/ContributorProfileDialog')).ContributorProfileDialog }));
const WechatAccountLink = lazy(async () => ({ default: (await import('../../components/WechatAccountLink')).WechatAccountLink }));
const DrawingNotice = lazy(async () => ({ default: (await import('../editor/DrawingNotice')).DrawingNotice }));
const EditorScheduleFields = lazy(async () => ({ default: (await import('../editor/EditorScheduleFields')).EditorScheduleFields }));
const StopNameDialog = lazy(async () => ({ default: (await import('../editor/StopNameDialog')).StopNameDialog }));
const StationRenameDialog = lazy(async () => ({ default: (await import('../review/StationRenameDialog')).StationRenameDialog }));

export interface AppModalsProps {
  t: (key: string) => string;
  editorPage: boolean;
  isAnswering: boolean;
  exploreCity: string | null;
  routeEditorEnabled: boolean;
  modals: ReturnType<typeof useAccountAndModals>;
  editor: ReturnType<typeof useEditorSession>;
  setLoading: (loading: boolean) => void;
  gameAccount: any;
  setGameAccount: (account: any) => void;
  gameAccessToken: string;
  setGameAccessToken: (token: string) => void;
  gameAuthLoading: boolean;
  setGameAuthLoading: (loading: boolean) => void;
}

export function AppModals({
  t,
  editorPage,
  isAnswering,
  exploreCity,
  routeEditorEnabled,
  modals,
  editor,
  setLoading,
  gameAccount,
  setGameAccount,
  gameAccessToken,
  setGameAccessToken,
  gameAuthLoading,
  setGameAuthLoading,
}: AppModalsProps) {
  return (
    <Suspense fallback={null}>
      {modals.contributorId && (
        <ContributorProfileDialog key={modals.contributorId} id={modals.contributorId} onClose={modals.closeContributorProfile} />
      )}

      {(editor.namingStopIdx !== null || editor.stationInsertion) && (
        <StopNameDialog
          editorPage={editorPage}
          inserting={Boolean(editor.stationInsertion)}
          namingValue={editor.namingValue}
          setNamingValue={editor.setNamingValue}
          stopType={editor.namingStopType}
          setStopType={editor.setNamingStopType}
          timedNote={editor.namingTimedNote}
          setTimedNote={editor.setNamingTimedNote}
          handleSaveStopName={editor.handleSaveStopName}
          onCancel={() => {
            editor.setNamingStopIdx(null);
            editor.setStationInsertion(undefined);
            editor.setNamingValue('');
            editor.setNamingStopType('standard');
            editor.setNamingTimedNote('');
          }}
        />
      )}

      {/* User Submission Info Form Modal */}
      {editor.showSubmitModal && createPortal(
        <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm pointer-events-auto">
          <div className={`bg-slate-900 border border-slate-700 px-6 py-6 rounded-[2.5rem] shadow-2xl w-full max-w-sm flex flex-col gap-4 text-white max-h-[85dvh] overflow-y-auto ${editorPage ? 'route-editor-dialog' : ''}`}>
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${editor.editorLineStatus === 'deleted' ? 'bg-red-500' : editor.editorLineStatus === 'suspended' ? 'bg-slate-400' : 'bg-emerald-500 animate-pulse'}`} />
              <h3 className="text-base font-black tracking-tight">线路信息与证明材料</h3>
              {editorPage && editor.editorLineStatus === 'suspended' && (
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">停运线路</span>
              )}
              {editorPage && editor.editorLineStatus === 'deleted' && (
                <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">不存在线路 · 审核后删除</span>
              )}
            </div>
            {editorPage && (editor.editorRouteEndpoints.start || editor.editorRouteEndpoints.end) && (
              <p className="-mt-2 text-xs font-semibold text-slate-400">
                {editor.editorRouteEndpoints.start || '—'} → {editor.editorRouteEndpoints.end || '—'}
              </p>
            )}

            {editorPage && editor.editorTarget?.siblings && editor.editorTarget.siblings.length > 0 && (() => {
              const isUnsuspending = Boolean(editor.editorTarget.draft?.workspace?.originalSuspended && editor.editorLineStatus === 'normal');
              const eligible = editor.editorLineStatus === 'deleted'
                ? editor.editorTarget.siblings
                : editor.editorLineStatus === 'suspended'
                  ? editor.editorTarget.siblings.filter(s => !s.line.suspended)
                  : isUnsuspending
                    ? editor.editorTarget.siblings.filter(s => s.line.suspended)
                    : [];
              if (!eligible.length) return null;
              const crossCities = [...new Set(eligible.map(s => s.city).filter((c): c is string => Boolean(c)))];
              return (
                <label className="flex items-start gap-2 rounded-xl border border-slate-700/60 bg-slate-800/50 px-3 py-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5 shrink-0"
                    checked={editor.applyToAllDirections}
                    onChange={e => editor.setApplyToAllDirections(e.target.checked)}
                  />
                  <span className="min-w-0">
                    <span className="font-bold block">
                      同时应用到其他 {eligible.length} 个方向{crossCities.length ? `（含跨城：${crossCities.join('、')}）` : ''}
                    </span>
                    <span className="text-[11px] opacity-75 block truncate">
                      {eligible.map(s => (s.city ? `[${s.city}] ` : '') + s.line.name).join('、')}
                    </span>
                  </span>
                </label>
              );
            })()}

            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3 w-full">
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <label className="text-[10px] font-bold text-slate-400">所属城市</label>
                    {editor.editorDisplayCities.length >= 2 && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600">
                        跨市线路
                      </span>
                    )}
                  </div>
                  <div
                    aria-label="所属城市"
                    className={`px-3 py-2 rounded-xl border text-xs font-bold w-full flex flex-wrap items-center gap-1.5 select-none ${
                      editorPage
                        ? 'bg-[#f3efe4] border-[#dfd9c8] text-[#162743]'
                        : 'bg-slate-800/70 border-slate-700 text-slate-200'
                    }`}
                  >
                    <span>{editor.editorDisplayCities.join(' · ') || editor.submitCity || '待根据站点自动识别'}</span>
                  </div>
                  {editor.editorDisplayCities.length >= 2 && (
                    <p className="text-[11px] text-slate-400">
                      按沿途站点识别，审核发布后同步至以上城市。
                    </p>
                  )}
                </div>
              </div>

              {editorPage && <EditorScheduleFields schedule={editor.editorSchedule} />}
              {editorPage && (
                <div className="flex flex-col gap-1">
                  <label htmlFor="direction-note" className="text-[10px] font-bold text-slate-400">方向备注（仅当前方向，最多 {ROUTE_NOTE_LIMIT} 字）</label>
                  <input id="direction-note" type="text" maxLength={ROUTE_NOTE_LIMIT}
                    placeholder="例如：师院东区首班车 07:00 发车"
                    value={editor.submitDirectionNote}
                    onChange={event => editor.setSubmitDirectionNote(event.target.value)}
                    className="px-3 py-1.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-emerald-500 text-[11px] font-bold placeholder:text-slate-500 w-full"
                  />
                </div>
              )}
              {editorPage && (
                <div className="flex flex-col gap-3 rounded-2xl border border-[#dfd9c8] bg-[#f7f4ea] p-3 text-[#162743]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#162743]">线路标签（必选）</span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold text-[#5b6472]">巴士类别</span>
                    <div className="flex flex-wrap gap-1.5">
                      {BUS_CATEGORIES.map(category => {
                        const active = editor.submitBusCategory === category;
                        return (
                          <button
                            key={category}
                            type="button"
                            aria-pressed={active}
                            title={BUS_CATEGORY_GUIDELINES[category]}
                            onClick={() => editor.setSubmitBusCategory(category)}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold transition-all ${
                              active
                                ? BUS_CATEGORY_CHIP_ACTIVE_CLASSES[category]
                                : `${BUS_CATEGORY_BADGE_CLASSES[category]} hover:brightness-95`
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-white' : BUS_CATEGORY_DOT_CLASSES[category]}`}
                            />
                            <span>{category}</span>
                          </button>
                        );
                      })}
                    </div>
                    {editor.submitBusCategory && (
                      <p className="mt-1 rounded-xl border border-[#e3decb] bg-white px-3 py-2 text-[11px] leading-relaxed text-[#334155]">
                        <span className="font-bold text-[#162743]">{editor.submitBusCategory}：</span>
                        {BUS_CATEGORY_GUIDELINES[editor.submitBusCategory]}
                      </p>
                    )}
                    <details className="mt-0.5 text-[11px] text-[#475569]">
                      <summary className="cursor-pointer select-none font-semibold text-[#2563eb] hover:underline">
                        查看巴士类别划分准则
                      </summary>
                      <ul className="mt-2 space-y-2 rounded-xl border border-[#e3decb] bg-white p-3 text-[11px] leading-relaxed text-[#334155] shadow-sm">
                        {BUS_CATEGORIES.map(category => (
                          <li key={category} className="flex flex-col gap-0.5">
                            <span className={`inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${BUS_CATEGORY_BADGE_CLASSES[category]}`}>
                              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${BUS_CATEGORY_DOT_CLASSES[category]}`} />
                              {category}
                            </span>
                            <span className="pl-0.5 text-[#475569]">{BUS_CATEGORY_GUIDELINES[category]}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                  <div className="flex flex-col gap-1.5 border-t border-[#e5e0d0] pt-2.5">
                    <span className="text-[11px] font-semibold text-[#5b6472]">停靠方式类别</span>
                    <div className="flex flex-wrap gap-1.5">
                      {STOP_MODES.map(mode => {
                        const active = editor.submitStopMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={active}
                            onClick={() => editor.setSubmitStopMode(mode)}
                            className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-all ${
                              active
                                ? 'border-[#162743] bg-[#162743] text-white shadow-sm'
                                : 'border-[#d8d3c2] bg-white text-[#334155] hover:border-[#94a3b8] hover:text-[#162743]'
                            }`}
                          >
                            {mode}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-slate-400">线路名称（必填）</label>
                <input
                  type="text"
                  placeholder="如：923路"
                  value={editor.submitLineName}
                  onChange={e => editor.setSubmitLineName(e.target.value)}
                  className="px-3 py-2.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-emerald-500 text-xs font-bold placeholder:text-slate-500 w-full"
                />
              </div>

              {editorPage && (
                <div className="flex flex-col gap-1">
                  <label htmlFor="route-note" className="text-[10px] font-bold text-slate-400">线路备注（选填，最多 {ROUTE_NOTE_LIMIT} 字）</label>
                  <input
                    type="text"
                    maxLength={ROUTE_NOTE_LIMIT}
                    id="route-note"
                    aria-describedby="route-note-hint"
                    placeholder="例如：仅周末及节假日运营"
                    value={editor.submitLineNote}
                    onChange={event => editor.setSubmitLineNote(event.target.value)}
                    className="px-3 py-1.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-emerald-500 text-[11px] font-bold placeholder:text-slate-500 w-full"
                  />
                  <p id="route-note-hint" className="text-[11px] text-slate-400">线路名称、线路备注和标签适用于全部方向。</p>
                </div>
              )}

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-slate-400">{editorPage ? '变更理由（可选）' : '数据来源（可选）'}</label>
                <textarea
                  placeholder="例如：运营公告链接、生效日期或线路变更说明"
                  value={editor.submitDataSourceText}
                  onChange={e => editor.setSubmitDataSourceText(e.target.value)}
                  className="px-3 py-1.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-emerald-500 text-[11px] font-bold placeholder:text-slate-500 w-full h-12 resize-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold text-slate-400 flex items-center justify-between">
                  <span>上传公告或站牌照片（可选）</span>
                  {editor.submitDataSourceImages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => editor.setSubmitDataSourceImages([])}
                      className="text-[9px] text-m3-error hover:opacity-80 font-bold"
                    >
                      清除所有图片 ({editor.submitDataSourceImages.length}/5)
                    </button>
                  )}
                </label>

                {editor.submitDataSourceImages.length > 0 && (
                  <div className="grid grid-cols-5 gap-1.5 mb-1.5">
                    {editor.submitDataSourceImages.map((imgBase64, idx) => (
                      <div key={idx} className="relative aspect-square rounded-lg overflow-hidden border border-slate-700 bg-slate-900 group">
                        <img src={imgBase64} alt={`Preview ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => { editor.setSubmitDataSourceImages(prev => prev.filter((_, i) => i !== idx)); }}
                          className="absolute top-1 right-1 p-0.5 bg-m3-error hover:opacity-90 rounded-full text-white cursor-pointer shadow-md transition"
                          title="删除图片"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    id="data-source-image-file"
                    className="hidden"
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length > 0) {
                        const newTotal = editor.submitDataSourceImages.length + files.length;
                        if (newTotal > 5) {
                          alert(`本次最多只能上传5张图片（当前已添加${editor.submitDataSourceImages.length}张，您又选择了${files.length}张）`);
                        }
                        const sliceCount = Math.max(0, 5 - editor.submitDataSourceImages.length);
                        const allowedFiles = files.slice(0, sliceCount);
                        try {
                          setLoading(true);
                          const promises = allowedFiles.map(file => compressImageToBase64(file as File));
                          const compressedList = await Promise.all(promises);
                          editor.setSubmitDataSourceImages(prev => [...prev, ...compressedList]);
                          setLoading(false);
                        } catch {
                          setLoading(false);
                          alert('图片文件读取失败，请检查文件类型。');
                        }
                      }
                    }}
                  />
                  <label
                    htmlFor="data-source-image-file"
                    className="flex-1 px-3 py-2 bg-slate-800 hover:bg-slate-750 text-slate-300 border border-slate-700 border-dashed rounded-xl text-center text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                  >
                    添加图片 (已添加 {editor.submitDataSourceImages.length} / 5)
                  </label>
                </div>
                <span className="text-[9px] text-slate-500 leading-tight">
                  可附运营公告或站牌照片，方便审核员核实。
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-2">
              <button
                onClick={() => {
                  editor.restoreEditorInfo.current?.();
                  editor.restoreEditorInfo.current = null;
                  editor.setShowSubmitModal(false);
                }}
                className="px-4 py-2 border border-slate-700 rounded-xl hover:bg-slate-800 text-xs text-slate-300 font-bold"
              >
                取消
              </button>
              <button
                onClick={editor.saveWorkspaceInfo}
                className="px-5 py-2 rounded-xl bg-emerald-600 border border-emerald-500 hover:bg-emerald-500 text-xs text-white font-black shadow-lg shadow-emerald-500/15"
              >
                保存
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {editor.showDrawNotice && (
        <DrawingNotice editorPage={editorPage} noticeCountdown={editor.noticeCountdown} closeNotice={editor.closeNotice} />
      )}

      {modals.showAdminLogin && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/30 backdrop-blur-sm pointer-events-auto">
          <div className="bg-slate-900 border border-slate-700 p-6 rounded-3xl shadow-2xl w-full max-w-xs flex flex-col gap-4 text-white">
            <h3 className="text-sm font-black tracking-tight text-center">输入密码</h3>
            <input
              type="password"
              placeholder="密码"
              value={modals.adminPassword}
              onChange={e => modals.setAdminPassword(e.target.value)}
              className="px-4 py-2.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-blue-500 text-xs font-bold"
              onKeyDown={e => e.key === 'Enter' && modals.handleAdminLoginVerify()}
            />
            <div className="flex justify-end gap-3 mt-1">
              <button
                type="button"
                onClick={() => { modals.setShowAdminLogin(false); modals.setAdminPassword(''); }}
                className="px-4 py-2 border border-slate-700 rounded-xl hover:bg-slate-800 text-xs text-slate-300 font-bold"
              >
                取消
              </button>
              <button
                type="button"
                onClick={modals.handleAdminLoginVerify}
                className="px-5 py-2 rounded-xl bg-blue-600 border border-blue-500 hover:bg-blue-500 text-xs text-white font-black"
              >
                确定
              </button>
            </div>
          </div>
        </div>
      )}

      <WechatAccountLink
        account={gameAccount}
        accessToken={gameAccessToken}
        authLoading={gameAuthLoading}
        hideTrigger={isAnswering || editorPage || Boolean(exploreCity)}
        triggerClassName="hidden md:block"
        notificationsEnabled={routeEditorEnabled && !editorPage}
        open={modals.showSettings}
        tab={modals.settingsTab}
        onTabChange={modals.setSettingsTab}
        onOpen={modals.openSignIn}
        onClose={() => modals.setShowSettings(false)}
        onSignedIn={(account, accessToken) => {
          setGameAccount(account);
          setGameAccessToken(accessToken);
          setGameAuthLoading(false);
        }}
        onLogout={() => {
          editor.resetOnLogout();
          setGameAccessToken('');
          setGameAccount(null);
          setGameAuthLoading(false);
        }}
      >
        <div className="flex flex-col items-center justify-center min-h-full py-2 gap-4 bg-m3-surface select-none">
          <div className="size-16 bg-m3-primary-container border border-m3-outline-variant/35 rounded-3xl flex items-center justify-center shadow-lg mb-1 transition-colors hover:scale-105 hover:rotate-2 duration-300">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M4 17H20" stroke="#3B6B91" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <path d="M17 4V20" stroke="#3B6B91" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <path d="M8 20V13L13 8H22" stroke="#3B6B91" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-m3-on-surface">{t('title')}</h3>
          <div className="px-3 py-1 bg-m3-primary-container rounded-full border border-m3-outline/5 select-none font-sans">
            <span className="text-xs font-semibold text-m3-on-primary-container tracking-widest uppercase">busline 5.5</span>
          </div>
          <div className="flex flex-col items-center mt-2 gap-3">
            <button type="button"
              onClick={modals.handleFooterClick}
              className="text-sm font-semibold text-m3-secondary cursor-pointer hover:text-m3-primary transition-colors select-none"
            >
              @TsFeng
            </button>
            <div className="flex items-center gap-2.5">
              <QQGroupLink className="size-10 flex items-center justify-center rounded-xl bg-[#1EBAFC] text-white hover:bg-[#0FA8E8] transition-colors shadow-sm cursor-pointer border border-[#0FA8E8]/25" />
              <a
                aria-label="哔哩哔哩主页" href="https://space.bilibili.com/24964342"
                target="_blank"
                rel="noreferrer"
                className="size-10 flex items-center justify-center rounded-xl bg-[#fb7299] text-white hover:bg-[#ff8eb3] transition-colors shadow-sm border border-[#ff8eb3]/20 hover:scale-110 active:scale-95"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.755 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386z" />
                </svg>
              </a>
              <a
                aria-label="GitHub 主页" href="https://github.com/tsfeng6"
                target="_blank"
                rel="noreferrer"
                className="size-10 flex items-center justify-center rounded-xl bg-slate-900 text-white hover:bg-black transition-colors shadow-sm border border-slate-800"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                  />
                </svg>
              </a>
            </div>
          </div>
          <UploadRulesButton />
          <section className="mt-2 w-full max-w-sm select-text border-t border-m3-outline-variant/60 pt-4 text-sm leading-6 text-m3-secondary">
            <h4 className="mb-1 font-bold text-m3-on-surface">数据来源与使用说明</h4>
            <p>巴士线路图数据来自网络采集和社区贡献，仅供参考，限于个人学习和兴趣研究使用。</p>
            <p className="mt-2">如有侵权或投诉请发送至{' '}
              <a className="inline-block font-medium text-m3-primary underline underline-offset-2" href="mailto:hextyrz@gmail.com">hextyrz@gmail.com</a>
            </p>
          </section>
        </div>
      </WechatAccountLink>

      {editor.stationRename && (
        <StationRenameDialog
          station={editor.stationRename}
          draft={editor.stationDraftToEdit}
          onClose={() => {
            editor.setStationRename(undefined);
            editor.setStationDraftToEdit(undefined);
          }}
          onSave={draft => {
            editor.saveActiveWorkspace();
            editor.setStationDrafts(drafts => drafts.some(entry => entry.localId === draft.localId)
              ? drafts.map(entry => entry.localId === draft.localId ? draft : entry)
              : [...drafts, draft]);
            editor.setStationRename(undefined);
            editor.setStationDraftToEdit(undefined);
            if (!editorPage) editor.enterEditor();
          }}
        />
      )}
    </Suspense>
  );
}
