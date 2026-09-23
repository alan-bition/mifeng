import "dotenv/config";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
const env = {
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  WECHAT_MODE: "local",
};
const original = await fs.readFile("Frontend/services/config.ts", "utf8");
let server;
try {
  let r = spawnSync("npx", ["tsx", "scripts/prepare-ui.ts"], {
    env,
    stdio: "inherit",
  });
  if (r.status) process.exitCode = 1;
  else {
    server = spawn("npx", ["tsx", "scripts/test-server.ts"], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    server.stdout.on("data", (b) => process.stdout.write(b));
    await fs.writeFile(
      "Frontend/services/config.ts",
      'export const API_BASE = "http://127.0.0.1:4319/api";\nexport const WECHAT_MODE = "local";\nexport const WECHAT_SUBSCRIBE_TEMPLATE_ID = "";\nexport const LEGAL_OPERATOR_NAME = "【本地测试运营主体】";\nexport const LEGAL_OPERATOR_CONTACT = "【本地测试联系方式】";\nexport const LEGAL_DATA_RETENTION = "【本地测试保存期限】";\n',
    );
    r = spawnSync("node", ["scripts/build-frontend.mjs"], { stdio: "inherit" });
    for (let i = 0; i < 30; i++) {
      try {
        if ((await fetch("http://127.0.0.1:4319/health")).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    r = spawnSync(
      "node",
      [
        process.argv.includes("--layout")
          ? "scripts/layout-tests.mjs"
          : "scripts/ui-tests.mjs",
      ],
      {
        env,
        stdio: "inherit",
        timeout:
          process.argv.includes("--layout") || process.env.UI_BRIDGE === "1"
            ? 900000
            : 300000,
      },
    );
    process.exitCode = r.status ?? 1;
  }
} finally {
  spawnSync("node", ["scripts/reset-native-session.mjs"], {
    timeout: 10000,
    stdio: "ignore",
  });
  await fs.writeFile("Frontend/services/config.ts", original);
  spawnSync("node", ["scripts/build-frontend.mjs"], { stdio: "inherit" });
  if (server?.pid) process.kill(-server.pid, "SIGTERM");
}
