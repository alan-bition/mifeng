import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { sourceHash } from "./source-hash.mjs";
const started = new Date().toISOString();
const reportDir = process.env.ACCEPT_REPORT_DIR ?? "docs/reports";
await fs.mkdir(reportDir, { recursive: true });
const phases = [];
async function run(name, cmd, args, log, prerequisite = false) {
  const result = spawnSync(cmd, args, {
    encoding: "utf8",
    env: process.env,
    timeout: 300000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const output = (result.stdout ?? "") + (result.stderr ?? "");
  phases.push({
    name,
    status:
      result.status === 0 ? "passed" : prerequisite ? "blocked" : "failed",
    exitCode: result.status,
  });
  if (log) await fs.writeFile(path.join(reportDir, log), output);
  console.log(`${name}: ${phases.at(-1).status}`);
  if (result.status !== 0) throw new Error(`${name}未通过，参见阶段日志`);
  return output;
}
let ui = null,
  backend = null;
try {
  const target = new URL(process.env.TEST_DATABASE_URL ?? "http://invalid");
  if (
    target.hostname !== "127.0.0.1" ||
    target.pathname !== "/mifeng_test" ||
    target.port !== "54330"
  )
    throw new Error(
      "测试库目标未经确认：仅允许 127.0.0.1:54330/mifeng_test；未执行数据库操作",
    );
  phases.push({ name: "测试库目标", status: "passed" });
  await run(
    "Docker 环境",
    "docker",
    ["compose", "ps", "--format", "json"],
    "environment.log",
    true,
  );
  await run(
    "测试库连接",
    "npx",
    ["tsx", "scripts/verify-test-db.ts"],
    "database.log",
    true,
  );
  if (process.argv.includes("--preflight-only")) {
    await run(
      "原生自动化连接",
      "node",
      ["scripts/check-native.mjs"],
      "native-environment.log",
      true,
    );
    throw new Error("本次仅检查前置环境，未执行业务和界面验收");
  }
  await run("类型与源码边界", "npm", ["run", "check"], "engineering.log");
  const before = await fs.readFile("docs/openapi.json", "utf8");
  await run("接口契约生成", "npm", ["run", "docs:api"], "contract.log");
  if (before !== (await fs.readFile("docs/openapi.json", "utf8"))) {
    phases.push({ name: "接口文档同步", status: "failed" });
    throw new Error("OpenAPI 原文件与契约不一致，已生成新文件，请审阅后重跑");
  }
  phases.push({ name: "接口文档同步", status: "passed" });
  await run("构建", "npm", ["run", "build"], "build.log");
  try {
    await run(
      "独立数据库与业务测试",
      "node",
      ["scripts/test-backend.mjs"],
      "business.log",
    );
  } finally {
    const evidence = JSON.parse(
      await fs.readFile("docs/reports/backend-evidence.json", "utf8"),
    );
    if (
      evidence.started >= started &&
      evidence.sourceHash === (await sourceHash())
    )
      backend = JSON.parse(
        await fs.readFile("docs/reports/backend-tests.json", "utf8"),
      );
  }
  if (process.argv.includes("--skip-native")) {
    phases.push({
      name: "原生页面流程",
      status: "blocked",
      reason: "本次显式跳过原生自动化；不沿用旧版结果。",
    });
  } else {
    await run(
      "原生自动化连接",
      "node",
      ["scripts/check-native.mjs"],
      "native-environment.log",
      true,
    );
    try {
      await run("原生页面流程", "node", ["scripts/run-ui.mjs"], "native.log");
    } finally {
      const evidence = JSON.parse(
        await fs.readFile("docs/reports/native-tests.json", "utf8"),
      );
      if (
        evidence.started >= started &&
        evidence.sourceHash === (await sourceHash())
      )
        ui = evidence;
    }
  }
} catch (e) {
  phases.push({ name: "未完成原因", status: "blocked", reason: String(e) });
}
const hash = await sourceHash();
const prd = await fs.readFile("PROJECT_PRD.md", "utf8");
const ids = [
  ...new Set(
    [
      ...prd.matchAll(
        /^\| ((?:ENG|AUTH|FAM|PREF|REC|TIMER|STAT|REM|SAFE|UI)-\d+) \|/gm,
      ),
    ].map((m) => m[1]),
  ),
];
const cases = [
  ...(backend?.testResults ?? []).flatMap((s) =>
    (s.assertionResults ?? []).map((t) => ({
      name: t.fullName,
      status: t.status === "passed" ? "passed" : "failed",
    })),
  ),
  ...(ui?.results ?? []).map((t) => ({
    name: t.id + " " + t.name,
    status: t.status,
  })),
];
async function currentEvidence(file) {
  try {
    const evidence = JSON.parse(await fs.readFile(file, "utf8"));
    return evidence.sourceHash === hash ? evidence : null;
  } catch {
    return null;
  }
}
// Full requirement approval must explicitly enumerate every PRD branch with evidence.
const faults = await currentEvidence("docs/reports/faults/results.json");
const coverage = await currentEvidence("docs/reports/coverage-review.json");
const requirements = ids.map((id) => {
  const evidence = cases.filter((c) => new RegExp(`\\b${id}\\b`).test(c.name));
  const review = coverage?.requirements?.find((r) => r.id === id);
  let status = evidence.some((c) => c.status === "failed")
    ? "failed"
    : evidence.length
      ? "partial"
      : "not_run";
  let reason =
    status === "partial"
      ? "已执行具名场景；完整编号仍需逐分支核对及界面证据。"
      : "本次没有足够证据。";
  const phasePassed = (names) =>
    names.every((name) =>
      phases.some((p) => p.name === name && p.status === "passed"),
    );
  if (id === "ENG-01" && phasePassed(["类型与源码边界", "构建"]))
    status = "passed";
  if (
    id === "ENG-02" &&
    phasePassed(["接口文档同步"]) &&
    evidence.length &&
    evidence.every((c) => c.status === "passed")
  )
    status = "passed";
  if (
    id === "ENG-03" &&
    phasePassed(["独立数据库与业务测试"]) &&
    evidence.some(
      (c) => c.name.includes("实际服务进程重启") && c.status === "passed",
    )
  )
    status = "passed";
  if (
    id === "ENG-04" &&
    ["unconfirmed-target", "database-unavailable", "native-unavailable"].every(
      (name) =>
        faults?.results?.some((r) => r.name === name && r.status === "passed"),
    )
  ) {
    status = "passed";
    evidence.push(
      ...faults.results.map((r) => ({ name: r.name, status: r.status })),
    );
  }
  if (
    review?.branches?.length &&
    review.branches.every((b) => b.status === "passed" && b.evidence?.length) &&
    status !== "failed"
  )
    status = "passed";
  if (status === "passed") reason = "本次工程阶段或完整分支审查有对应证据。";
  return { id, status, evidence, reason, ...(review ? { review } : {}) };
});
const matrixEvidence = await currentEvidence("docs/reports/native-layout.json");
const matrixComplete =
  matrixEvidence?.status === "passed" &&
  matrixEvidence?.cases?.length > 0 &&
  matrixEvidence.cases.every((c) => c.status === "passed");
const matrix = {
  status: matrixComplete ? "passed" : "blocked",
  reason: matrixComplete
    ? "同源码版本的原生布局测量已通过。"
    : "缺少当前源码版本的全部页面 × 320/375/430 × 1/1.3/1.6、键盘及安全区原生测量；网页视觉稿检查不替代此项。",
};
const qa = await fs.readFile("design-qa.md", "utf8").catch(() => "");
const designPassed = /final result:\s*passed/.test(qa) && qa.includes(hash);
const complete =
  phases.every((p) => p.status === "passed") &&
  requirements.every((r) => r.status === "passed") &&
  matrixComplete &&
  designPassed;
const report = {
  started,
  finished: new Date().toISOString(),
  sourceHash: hash,
  node: process.version,
  status: complete
    ? "passed"
    : phases.some((p) => p.status === "failed")
      ? "failed"
      : "blocked",
  phases,
  requirements,
  matrix,
  designQa: designPassed ? "passed" : "blocked",
  realWechat: "未运行，本期使用显式模拟适配层",
  realDevices: "未运行",
};
await fs.writeFile(
  path.join(reportDir, "acceptance.json"),
  JSON.stringify(report, null, 2),
);
await fs.writeFile(
  path.join(reportDir, "acceptance.md"),
  `# 本地验收报告\n\n状态：${report.status}。${complete ? "全部本地验收门槛通过。" : "不能判定完整通过。"}\n\n时间：${report.finished}\n\n源码 SHA-256：${hash}\n\n${phases.map((p) => `- ${p.name}：${p.status}${p.reason ? "；" + p.reason : ""}`).join("\n")}\n\n本次业务测试：${backend?.numPassedTests ?? 0} 通过；原生具名流程：${ui?.results?.filter((r) => r.status === "passed").length ?? 0} 通过。未运行阶段不采用旧报告的结果。\n\n${matrix.reason}\n\n| PRD 编号 | 状态 | 具名场景数 |\n| --- | --- | --- |\n${requirements.map((r) => `| ${r.id} | ${r.status} | ${r.evidence.length} |`).join("\n")}\n\npartial 表示已有部分场景通过，不代表该验收编号完整通过。详细证据见 acceptance.json。设计 QA：${report.designQa}；真实微信与真机未运行。\n`,
);
process.exitCode = complete ? 0 : 1;
