import { spawnSync } from "node:child_process";
import "dotenv/config";
import fs from "node:fs/promises";
import { sourceHash } from "./source-hash.mjs";
const started = new Date().toISOString();
const env = {
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  WECHAT_MODE: "local",
};
const url = new URL(env.DATABASE_URL ?? "http://invalid");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "54330" ||
  url.pathname !== "/mifeng_test"
)
  throw new Error("Independent test database required");
for (const args of [
  ["tsx", "scripts/database.ts", "migrate"],
  ["vitest", "run"],
]) {
  const r = spawnSync("npx", args, { stdio: "inherit", env });
  await fs.mkdir("docs/reports", { recursive: true });
  await fs.writeFile(
    "docs/reports/backend-evidence.json",
    JSON.stringify(
      {
        started,
        finished: new Date().toISOString(),
        sourceHash: await sourceHash(),
        phase: args[0],
        exitCode: r.status,
      },
      null,
      2,
    ),
  );
  if (r.status !== 0) process.exit(r.status ?? 1);
}
