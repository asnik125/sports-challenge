import { APP_VERSION } from "@/lib/version";
import { resolveBuildSha } from "@/lib/buildInfo";

export function AppFooter() {
  const buildSha = resolveBuildSha();

  return (
    <footer className="app-footer">
      {APP_VERSION} · {buildSha}
    </footer>
  );
}
