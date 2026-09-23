import "dotenv/config";
import fs from "node:fs/promises";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { sourceHash } from "./source-hash.mjs";
const root = "docs/reports/faults";
const results = [];
function docker(args) {
  const r = spawnSync("docker", ["compose", ...args], {
    encoding: "utf8",
    timeout: 60000,
  });
  if (r.status !== 0) throw new Error(`Docker ${args[0]} failed`);
}
async function scenario(name, env, verify) {
  const directory = `${root}/${name}`;
  const r = spawnSync(
    "node",
    ["scripts/accept-local.mjs", "--preflight-only"],
    {
      encoding: "utf8",
      timeout: 30000,
      env: { ...process.env, ...env, ACCEPT_REPORT_DIR: directory },
    },
  );
  assert.equal(r.status, 1, "故障验收应非零退出，并正常生成报告");
  const report = JSON.parse(
    await fs.readFile(`${directory}/acceptance.json`, "utf8"),
  );
  assert.equal(report.status, "blocked");
  assert.ok(report.requirements.some((r) => r.status === "not_run"));
  verify(report);
  results.push({
    name,
    status: "passed",
    evidence: `${directory}/acceptance.json`,
  });
}
try {
  await scenario(
    "unconfirmed-target",
    {
      TEST_DATABASE_URL:
        "postgresql://invalid:invalid@127.0.0.1:54329/mifeng_dev",
    },
    (report) => {
      assert.ok(!report.phases.some((p) => p.name === "测试库连接"));
      assert.match(report.phases.at(-1).reason, /未执行数据库操作/);
    },
  );
  // Only the isolated test service is stopped; its volume and development service are preserved.
  docker(["stop", "postgres-test"]);
  try {
    await scenario("database-unavailable", {}, (report) => {
      assert.equal(
        report.phases.find((p) => p.name === "测试库连接").status,
        "blocked",
      );
      assert.ok(!report.phases.some((p) => p.name === "独立数据库与业务测试"));
    });
  } finally {
    docker(["up", "-d", "--wait", "postgres-test"]);
  }
  await scenario(
    "native-unavailable",
    { MINIPROGRAM_WS: "ws://127.0.0.1:1" },
    (report) => {
      assert.equal(
        report.phases.find((p) => p.name === "原生自动化连接").status,
        "blocked",
      );
      assert.ok(!report.phases.some((p) => p.name === "原生页面流程"));
    },
  );
} finally {
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(
    `${root}/results.json`,
    JSON.stringify(
      {
        finished: new Date().toISOString(),
        sourceHash: await sourceHash(),
        results,
      },
      null,
      2,
    ),
  );
}
console.log(
  `ENG-04: ${results.length} 个真实入口故障场景通过；独立测试数据库已恢复。`,
);
