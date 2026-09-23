import "dotenv/config";
import { spawnSync } from "node:child_process";
const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
const expected = process.env.NODE_ENV === "test" ? "mifeng_test" : "mifeng_dev";
if (
  !["127.0.0.1", "localhost"].includes(url.hostname) ||
  url.pathname !== `/${expected}` ||
  url.port !== (expected === "mifeng_test" ? "54330" : "54329")
)
  throw new Error("拒绝迁移：仅允许明确指定的本地独立开发／测试库");
const r = spawnSync(
  "npx",
  ["prisma", "migrate", "deploy", "--schema", "Backend/prisma/schema.prisma"],
  { stdio: "inherit", env: process.env },
);
process.exit(r.status ?? 1);
