import automator from "miniprogram-automator";
const timeout = setTimeout(() => process.exit(1), 8000);
try {
  const mini = await automator.connect({
    wsEndpoint: process.env.MINIPROGRAM_WS ?? "ws://127.0.0.1:9420",
  });
  await mini.callWxMethod("removeStorageSync", "mifeng.session");
  await mini.evaluate(function () {
    getApp().onLaunch({ query: {} });
  });
  await mini.callWxMethod("reLaunch", { url: "/pages/login/index" });
  mini.disconnect();
} finally {
  clearTimeout(timeout);
}
