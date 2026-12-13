export const uploadVersion = 'V2.11-2026-12-13';
export const contributionVersion = '2026-12-10';
export const reviewerContributionVersion = '2026-12-10';
export const reviewerCreditCutoff = Date.parse('2026-12-10T23:00:00+08:00');
export const reviewerContributionNotice =
  '我同意将我的审核工作作为“审核贡献”在本站公开署名。该授权仅用于署名展示，可联系运营方撤回。';

export const contributionSources = {
  firsthand: '自行调查或记录',
  operator: '公交运营方或交通主管部门公告',
  amap: '高德地图资料',
  thirdParty: '其他第三方资料',
  mixed: '多个来源',
} as const;

export type ContributionSource = keyof typeof contributionSources;
export type ContributionInput = { source: ContributionSource | ''; sourceNote: string; accepted: boolean };
export type Contribution = { source: ContributionSource; sourceNote: string; version: string; accepted: true };
export type ContributionReceipt = Omit<Contribution, 'accepted'> & { acceptedAt: number };

export const emptyContribution: ContributionInput = { source: '', sourceNote: '', accepted: false };

export function requiresSourceNote(source: ContributionInput['source']) {
  return source === 'operator' || source === 'thirdParty' || source === 'mixed';
}

export function contributionForSubmit(input: ContributionInput): Contribution | undefined {
  const sourceNote = input.sourceNote.trim();
  if (!input.accepted || !input.source || sourceNote.length > 500 || (requiresSourceNote(input.source) && !sourceNote)) return;
  return { source: input.source, sourceNote, version: contributionVersion, accepted: true };
}

export const contributionAgreement = [
  '对本次提交中依法由你享有著作权的内容，权利仍归你所有。你授予巴士线路图运营方一项全球范围内、无偿、非独占的许可，期限为相关内容的法定著作财产权保护期，限用于本项目的审核、复制、存储、整理、纠错、改编、署名和通过本站公开展示线路数据。本站可按提交账号标注贡献。',
  '对引用的第三方资料，请如实注明来源，并确保提交及拟进行的使用有合法依据。原有权利和许可条件继续适用。批量提供下载、以开放许可证发布或向站外分发受保护的贡献内容，须另行取得相应授权。',
  '证明图片和说明仅供提交者及有权限的审核、管理人员查看和核实。请只上传有权提交的材料，并遮挡无关个人信息。公开展示证明材料须另行取得相应授权。',
  '本站保存本次提交所用协议版本、同意时间及提交记录。本协议适用于本次明确同意后送审的贡献。',
] as const;

// Only used inside the signed editor. The server checks the authenticated account's receipt.
export function signedContribution(input: ContributionInput) {
  const value = contributionForSubmit({ ...input, accepted: true });
  return value && { ...value, version: uploadVersion };
}
