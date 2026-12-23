import { ExportedAuthUser, authUidFingerprint } from "./authExport";

export type AuthConsistencyResult = {
  consistent: boolean;
  beforeCount: number;
  afterCount: number;
  beforeHashCount: number;
  afterHashCount: number;
};

export function verifyAuthConsistency(
  before: ExportedAuthUser[],
  after: ExportedAuthUser[]
): AuthConsistencyResult {
  const beforeUids = authUidFingerprint(before);
  const afterUids = authUidFingerprint(after);
  const beforeHashCount = before.filter(user => Boolean(user.passwordHash)).length;
  const afterHashCount = after.filter(user => Boolean(user.passwordHash)).length;
  const consistent =
    beforeUids.length === afterUids.length &&
    beforeUids.every((uid, index) => uid === afterUids[index]) &&
    beforeHashCount === afterHashCount;

  if (!consistent) {
    throw new Error("Authentication export changed during the Firestore snapshot.");
  }

  return {
    consistent,
    beforeCount: before.length,
    afterCount: after.length,
    beforeHashCount,
    afterHashCount,
  };
}
