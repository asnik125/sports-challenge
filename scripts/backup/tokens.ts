const PRODUCTION_SCOPES = [
  "https://www.googleapis.com/auth/datastore",
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/identitytoolkit",
  "https://www.googleapis.com/auth/firebase.readonly",
];

export async function resolveAccessToken(opts: {
  emulator: boolean;
  credentialsPath?: string;
  impersonateServiceAccount?: string;
  accessToken?: string;
}): Promise<string> {
  if (opts.emulator) return "owner";

  const providedToken = opts.accessToken || process.env.BACKUP_ACCESS_TOKEN;
  if (providedToken) return providedToken;

  const impersonate =
    opts.impersonateServiceAccount || process.env.BACKUP_IMPERSONATE_SERVICE_ACCOUNT;
  if (impersonate) {
    const { GoogleAuth, Impersonated } = await import("google-auth-library");
    const auth = new GoogleAuth({ scopes: PRODUCTION_SCOPES });
    const sourceClient = await auth.getClient();
    const impersonated = new Impersonated({
      sourceClient,
      targetPrincipal: impersonate,
      lifetime: 3600,
      delegates: [],
      targetScopes: PRODUCTION_SCOPES,
    });
    const token = await impersonated.getAccessToken();
    if (!token.token) throw new Error("Could not obtain a keyless impersonated access token.");
    return token.token;
  }

  const credentialsPath = opts.credentialsPath || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!credentialsPath) {
    throw new Error(
      "Production backup requires keyless impersonation or a credentials path for the read-only service account."
    );
  }

  const { GoogleAuth } = await import("google-auth-library");
  const auth = new GoogleAuth({
    keyFile: credentialsPath,
    scopes: PRODUCTION_SCOPES,
  });
  const client = await auth.getClient();
  const token = await client.getAccessToken();
  if (!token.token) throw new Error("Could not obtain a read-only access token.");
  return token.token;
}
