import fs from "node:fs/promises";
import { sourceHash } from "./source-hash.mjs";
const hash = await sourceHash();
const cases = [],
  widths = [],
  findings = [];
for (const width of [320, 375, 430]) {
  try {
    const report = JSON.parse(
      await fs.readFile(`docs/reports/layout-${width}.json`, "utf8"),
    );
    if (report.sourceHash !== hash) throw new Error("源码版本不一致");
    for (const font of [1, 1.3, 1.6]) {
      const list = report.cases.filter((c) => c.font === font);
      if (list.length !== 31)
        findings.push(`${width}/${font} 需要31个场景，实际${list.length}`);
    }
    if (report.exceptions.length) findings.push(`${width} 存在运行时异常`);
    for (const c of report.cases) {
      const adjacentGaps = [];
      for (let i = 0; i < c.controls.length; i++)
        for (let j = i + 1; j < c.controls.length; j++) {
          const a = c.controls[i],
            b = c.controls[j];
          const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          const gap = Math.max(a.left, b.left) - Math.min(a.right, b.right);
          if (overlap > 10 && gap >= 0) adjacentGaps.push(gap);
        }
      const minHorizontalGap = adjacentGaps.length
        ? Math.min(...adjacentGaps)
        : null;
      cases.push({
        width,
        font: c.font,
        name: c.name,
        status: c.status,
        screenshot: c.screenshot,
        loginGaps: c.loginGaps,
        minHorizontalGap,
        findings: c.findings,
      });
      if (minHorizontalGap !== null && minHorizontalGap < 7.5)
        findings.push(`${width}/${c.font}/${c.name} 横向相邻操作间距不足8px`);
    }
    widths.push({ width, system: report.system, finished: report.finished });
  } catch (e) {
    findings.push(`${width}: ${e.message}`);
  }
}
let supplemental;
try {
  supplemental = JSON.parse(
    await fs.readFile("docs/reports/native-input-layout.json", "utf8"),
  );
} catch {}
const geometryPassed =
  widths.length === 3 &&
  cases.length === 279 &&
  cases.every((c) => c.status === "passed") &&
  !findings.length;
const supplementalPassed =
  supplemental?.sourceHash === hash && supplemental?.status === "passed";
const result = {
  sourceHash: hash,
  finished: new Date().toISOString(),
  status: geometryPassed && supplementalPassed ? "passed" : "blocked",
  geometryStatus: geometryPassed ? "passed" : "blocked",
  widths,
  cases,
  findings,
  fontMethod:
    "原生WXML/WXSS真实渲染；通过uiStyle/large注入三档显示状态，非系统设置变更",
  supplemental: supplementalPassed
    ? supplemental
    : {
        status: "not_run",
        remaining: [
          "实际输入键盘遮挡与恢复",
          "平台安全区",
          "实际系统字号映射",
          "纵向相邻控件间距",
        ],
      },
};
await fs.writeFile(
  "docs/reports/native-layout.json",
  JSON.stringify(result, null, 2),
);
console.log({
  status: result.status,
  geometryStatus: result.geometryStatus,
  cases: cases.length,
  findings,
});
