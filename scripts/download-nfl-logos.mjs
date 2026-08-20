import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const slugs = [
  "ari","atl","bal","buf","car","chi","cin","cle",
  "dal","den","det","gb","hou","ind","jax","kc",
  "lv","lac","lar","mia","min","ne","no","nyg",
  "nyj","phi","pit","sf","sea","tb","ten","wsh"
];

const outputDir = path.join(process.cwd(), "public", "team-logos", "nfl");
await mkdir(outputDir, { recursive: true });

async function download(slug) {
  const url = `https://a.espncdn.com/i/teamlogos/nfl/500/${slug}.png`;
  const response = await fetch(url, {
    headers: {
      Accept: "image/png,image/*;q=0.8,*/*;q=0.5",
      "User-Agent": "Mozilla/5.0 Sports-Challenge-Logo-Setup"
    }
  });

  if (!response.ok) {
    throw new Error(`${slug}: HTTP ${response.status} from ${url}`);
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("image")) {
    throw new Error(`${slug}: unexpected content type ${contentType}`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 1000) {
    throw new Error(`${slug}: downloaded file is unexpectedly small (${bytes.length} bytes)`);
  }

  await writeFile(path.join(outputDir, `${slug}.png`), bytes);
  console.log(`✓ ${slug}.png (${Math.round(bytes.length / 1024)} KB)`);
}

console.log(`Downloading ${slugs.length} NFL team logos to ${outputDir}`);
for (const slug of slugs) {
  await download(slug);
}
console.log("Done. Commit public/team-logos/nfl/*.png so production serves them locally.");
