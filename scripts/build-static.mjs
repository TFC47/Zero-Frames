import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const root = process.cwd();
const apiDir = path.join(root, "app", "api");
const stashDir = path.join(root, ".zf-api-stash");

// Run vendor asset sync first
execSync("node scripts/sync-vendor-assets.mjs", { stdio: "inherit" });

let movedApi = false;
if (fs.existsSync(apiDir)) {
  if (fs.existsSync(stashDir)) {
    fs.rmSync(stashDir, { recursive: true, force: true });
  }
  fs.renameSync(apiDir, stashDir);
  movedApi = true;
}

try {
  execSync("npx next build", {
    stdio: "inherit",
    env: { ...process.env, NEXT_PUBLIC_STATIC_ONLY: "1" },
  });
} finally {
  if (movedApi && fs.existsSync(stashDir)) {
    fs.renameSync(stashDir, apiDir);
  }
}
