// Puts the real domain (and optionally the X handle) everywhere the placeholder orion.example is used:
// the CLI default node, package.json homepage, README, deploy examples. Run once the domain is bought:
//   node scripts/set-domain.mjs orioncompute.xyz [x_handle]
import { readFileSync, writeFileSync } from "node:fs";
const [domain, x] = process.argv.slice(2);
if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain || "")) { console.error("usage: node scripts/set-domain.mjs <domain> [x_handle]"); process.exit(2); }
const files = ["src/cloud.js", "package.json", "README.md", "deploy/vps-push.sh", "deploy/vps-remote.sh"];
for (const f of files) {
  let s = readFileSync(f, "utf8");
  const n = s.split("orion.example").length - 1;
  s = s.split("orion.example").join(domain.toLowerCase());
  if (f === "README.md" && x && !s.includes("x.com/")) s = s.replace(/(npm \[orion-compute\]\(https:\/\/www\.npmjs\.com\/package\/orion-compute\))/, `$1 · GitHub [orion-compute/orion](https://github.com/orion-compute/orion) · X [@${x.replace(/^@/, "")}](https://x.com/${x.replace(/^@/, "")})`);
  writeFileSync(f, s);
  console.log(`${f}: ${n} replaced`);
}
