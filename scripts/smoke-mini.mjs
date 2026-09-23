import automator from "miniprogram-automator";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
const results = [];
const exceptions = [];
mini.on("exception", (e) => exceptions.push(String(e.message ?? e)));
const poll = async (fn) => {
  for (let i = 0; i < 40; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("页面未在8秒内达到预期状态");
};
try {
  await mini.mockWxMethod("showActionSheet", { tapIndex: 0 });
  let page = await mini.reLaunch("/pages/login/index");
  await page.waitFor(".primary");
  await (await page.$(".primary")).tap();
  assert.match(await page.data("error"), /同意/);
  results.push({ id: "AUTH-01", case: "未勾选协议阻止授权", status: "passed" });
  await (
    await page.$("checkbox-group")
  ).trigger("change", { value: ["agreed"] });
  await (await page.$(".primary")).tap();
  await poll(
    async () => (await mini.currentPage())?.path === "pages/home/index",
  );
  page = await mini.currentPage();
  await poll(async () => !!(await page.data("home")));
  assert.ok((await page.data("home")).family.id);
  await mini.screenshot({ path: "docs/design/native/02-home.png" });
  results.push({
    id: "AUTH-02",
    case: "模拟微信授权后真实后端登录并进入家庭首页",
    status: "passed",
  });
  const screens = [
    ["records", "/pages/records/index", true],
    ["stool", "/pages/record-form/index?type=stool"],
    ["formula", "/pages/record-form/index?type=formula_feed"],
    ["breast", "/pages/record-form/index?type=breast_feed"],
    ["rash", "/pages/record-form/index?type=diaper_rash"],
    ["temperature", "/pages/record-form/index?type=temperature"],
    ["supplement", "/pages/record-form/index?type=supplement"],
    ["care", "/pages/record-form/index?type=care"],
    ["sleep", "/pages/record-form/index?type=sleep"],
    ["stats", "/pages/stats/index", true],
    ["mine", "/pages/mine/index", true],
    ["family", "/pages/mine/family/index"],
    ["reminders", "/pages/mine/reminders/index"],
    ["baby", "/pages/mine/baby/index"],
    ["preferences", "/pages/mine/preferences/index"],
  ];
  for (const [name, url, tab] of screens) {
    page = tab ? await mini.switchTab(url) : await mini.reLaunch(url);
    await page.waitFor(".page");
    await new Promise((r) => setTimeout(r, 250));
    const error = await page.data("error");
    assert.ok(!error, `${name}: ${error}`);
    await mini.screenshot({ path: `docs/design/native/${name}.png` });
    results.push({ id: "UI-01", case: name, status: "passed" });
  }
  page = await mini.reLaunch("/pages/record-form/index?type=stool");
  await page.waitFor("textarea");
  await (await page.$("textarea")).input("本地自动化虚构记录");
  await (await page.$(".footer .primary")).tap();
  await poll(
    async () => (await mini.currentPage())?.path === "pages/records/index",
  );
  page = await mini.currentPage();
  await page.callMethod("refresh");
  const records = await page.data("records");
  assert.ok(
    records.some(
      (r) => r.note === "本地自动化虚构记录" && r.stoolAmount === "一般",
    ),
  );
  results.push({
    id: "REC-01 REC-03 SAFE-01",
    case: "原生表单保存至真实PostgreSQL并出现在历史数据",
    status: "passed",
  });
  console.log(JSON.stringify({ results, exceptions }, null, 2));
  await fs.writeFile(
    "docs/reports/native-smoke.json",
    JSON.stringify(
      { results, exceptions, system: await mini.systemInfo() },
      null,
      2,
    ),
  );
  assert.equal(exceptions.length, 0);
} finally {
  await mini.restoreWxMethod("showActionSheet");
  mini.disconnect();
}
