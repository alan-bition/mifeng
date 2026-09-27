import automator from "miniprogram-automator";
import fs from "node:fs/promises";
import assert from "node:assert/strict";

// Local scene injection checks our real WXML. WeChat's native single-page
// container and actual sending still require a later device test.
const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
const cases = [];
const exceptions = [];
mini.on("exception", (e) => exceptions.push(String(e.message ?? e)));
try {
  await mini.evaluate(() => {
    getApp().onShow({ scene: 1154, query: { share: "app" } });
    getApp().sharingQaRequests = 0;
  });
  await mini.mockWxMethod("request", function (options) {
    getApp().sharingQaRequests++;
    options.fail?.({ errMsg: "sharing QA: business request blocked" });
    return { abort() {} };
  });
  const system = await mini.systemInfo();
  const width = system.windowWidth;
  assert.ok([320, 375, 430].includes(width), `Unexpected width ${width}`);
  const dir = `docs/design/native/sharing/${width}`;
  await fs.mkdir(dir, { recursive: true });
  const pages =
    width === 375 ? ["login", "home", "records", "stats", "mine"] : ["login"];
  for (const name of pages) {
    for (const font of name === "login" ? [1, 1.3, 1.6] : [1]) {
      const p = await mini.reLaunch(`/pages/${name}/index?share=app`);
      assert.equal(await p.data("singlePage"), true);
      await p.setData({
        uiStyle: `--font-factor:${font};`,
        large: font >= 1.6,
      });
      const introduction = await p.$("public-intro");
      assert.ok(introduction, `${name}: public introduction missing`);
      const elements = await introduction.$$(
        ".public-intro, .intro-title, .intro-copy, .intro-note",
      );
      const nodes = [];
      for (const element of elements) {
        const size = await element.size();
        const position = await element.offset();
        nodes.push({
          ...position,
          ...size,
          right: position.left + size.width,
          bottom: position.top + size.height,
          "font-size": await element.style("font-size"),
          "padding-bottom": await element.style("padding-bottom"),
        });
      }
      assert.equal(
        nodes.length,
        6,
        "Measure root, title, three cards and footnote",
      );
      assert.ok(Math.abs(parseFloat(nodes[0]["font-size"]) - 15 * font) < 0.1);
      for (const node of nodes) {
        assert.ok(
          node.width > 0 && node.height > 0,
          "Visible content required",
        );
        assert.ok(
          node.left >= -0.5 && node.right <= width + 0.5,
          "Horizontal overflow",
        );
      }
      const share = await p.callMethod("onShareAppMessage", { from: "menu" });
      const timeline = await p.callMethod("onShareTimeline");
      assert.equal(share.path, "/pages/login/index?share=app");
      assert.equal(share.imageUrl, "/assets/share/friends.png");
      assert.equal(timeline.query, "share=app");
      assert.equal(timeline.imageUrl, "/assets/share/timeline.png");
      await mini.screenshot({ path: `${dir}/${name}-${font}.png` });
      await mini.pageScrollTo(10000);
      const scrollTop = await p.scrollTop();
      assert.ok(
        nodes.at(-1).bottom - scrollTop <=
          (await mini.systemInfo()).windowHeight + 1,
        "Footnote must be reachable",
      );
      if (scrollTop > 0)
        await mini.screenshot({ path: `${dir}/${name}-${font}-bottom.png` });
      cases.push({
        name,
        width,
        font,
        scrollTop,
        geometry: nodes,
        status: "passed",
      });
    }
  }
  const requests = await mini.evaluate(() => getApp().sharingQaRequests);
  assert.equal(requests, 0, "No business requests in scene 1154");
  assert.deepEqual(exceptions, []);
  await fs.mkdir("docs/reports", { recursive: true });
  await fs.writeFile(
    `docs/reports/sharing-ui-${width}.json`,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        method:
          "Developer Tools WXML, scene 1154 lifecycle injection; not a real WeChat single-page container",
        cases,
        requests,
        exceptions,
      },
      null,
      2,
    ),
  );
  console.log(
    `${width}px: ${cases.length} native layout states passed; ${requests} business requests`,
  );
} finally {
  await mini.restoreWxMethod("request");
  // Leave the simulator on a public page, without changing stored user sessions.
  mini.disconnect();
}
