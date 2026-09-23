import automator from "miniprogram-automator";
const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
try {
  const page = await mini.currentPage();
  console.log({
    page: page?.path,
    size: await page?.size(),
    system: await mini.systemInfo(),
  });
  await mini.screenshot({ path: "docs/design/native/01-login-initial.png" });
  console.log(await (await page?.$(".page"))?.text());
} finally {
  mini.disconnect();
}
