import { BackupBudget } from "./budget";
import { assertReadOnlyHttpMethod } from "./guards";

export type ExportedAuthUser = {
  localId: string;
  email?: string;
  emailVerified?: boolean;
  displayName?: string;
  passwordHash?: string;
  salt?: string;
  createdAt?: string;
  lastLoginAt?: string;
  providerUserInfo?: unknown[];
  disabled?: boolean;
};

export async function exportAuthUsers(opts: {
  projectId: string;
  authHost?: string;
  accessToken: string;
  budget: BackupBudget;
}): Promise<ExportedAuthUser[]> {
  const users: ExportedAuthUser[] = [];
  let nextPageToken: string | undefined;

  do {
    opts.budget.assertCanContinue();
    const url = opts.authHost
      ? `http://${opts.authHost}/identitytoolkit.googleapis.com/v1/projects/${opts.projectId}/accounts:batchGet?maxResults=1000${
          nextPageToken ? `&nextPageToken=${encodeURIComponent(nextPageToken)}` : ""
        }`
      : `https://identitytoolkit.googleapis.com/v1/projects/${opts.projectId}/accounts:batchGet?maxResults=1000${
          nextPageToken ? `&nextPageToken=${encodeURIComponent(nextPageToken)}` : ""
        }`;

    assertReadOnlyHttpMethod("GET", url);
    const response = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${opts.accessToken}` },
    });
    const json = await response.json();
    if (!response.ok) {
      throw new Error("Authentication export failed.");
    }
    opts.budget.restOperations += 1;
    for (const user of json.users || []) {
      users.push({
        localId: String(user.localId),
        email: user.email,
        emailVerified: user.emailVerified,
        displayName: user.displayName,
        passwordHash: user.passwordHash,
        salt: user.salt,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
        providerUserInfo: user.providerUserInfo,
        disabled: user.disabled,
      });
    }
    nextPageToken = json.nextPageToken;
  } while (nextPageToken);

  return users;
}

export function authUidFingerprint(users: ExportedAuthUser[]): string[] {
  return users.map(user => user.localId).sort();
}
