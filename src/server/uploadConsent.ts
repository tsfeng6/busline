import type { DatabaseSync } from 'node:sqlite';
import { uploadVersion, contributionVersion, type Contribution } from '../utils/contributionAgreement';

export function uploadConsents(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS edit_upload_consents (
    account TEXT NOT NULL, version TEXT NOT NULL, accepted_at INTEGER NOT NULL,
    PRIMARY KEY(account, version))`);
  const lookup = db.prepare('SELECT accepted_at FROM edit_upload_consents WHERE account=? AND version=?');
  const sign = db.prepare('INSERT OR IGNORE INTO edit_upload_consents VALUES(?,?,?)');
  return (account: string, input?: unknown) => {
    if (input !== undefined) {
      const body = input as { account?: unknown; version?: unknown; accepted?: unknown };
      if (body?.accepted !== true || body.account !== account || body.version !== uploadVersion)
        throw Object.assign(Error('账号或上传规范已更新，请刷新后重新确认。'), { status: 400 });
      sign.run(account, uploadVersion, Date.now());
    }
    return { account, version: uploadVersion, acceptedAt: Number(lookup.get(account, uploadVersion)?.accepted_at) || null };
  };
}

// The separate admin form and older clients still explicitly accept the per-order agreement.
export function submissionConsent(db: DatabaseSync, account: string, input: unknown, validate: (value: unknown) => Contribution) {
  const data = input as Partial<Contribution>;
  if (data?.version !== uploadVersion) return { ...validate(input), acceptedAt: undefined };
  const row = db.prepare('SELECT accepted_at FROM edit_upload_consents WHERE account=? AND version=?').get(account, uploadVersion);
  if (!row) throw Object.assign(Error('请先签署线路上传规范。'), { status: 403 });
  return { ...validate({ ...data, version: contributionVersion }), version: uploadVersion, acceptedAt: Number(row.accepted_at) };
}
