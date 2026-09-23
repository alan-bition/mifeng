import "dotenv/config";
import express from "express";
import { createApp } from "../Backend/src/app";
import { FixedClock } from "../Backend/src/lib/clock";
import { db } from "../Backend/src/services/database";
import { LocalWechat } from "../Backend/src/wechat/adapter";
const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
if (
  url.pathname !== "/mifeng_test" ||
  url.hostname !== "127.0.0.1" ||
  url.port !== "54330"
)
  throw new Error("Test server requires mifeng_test");
const clock = new FixedClock("2026-09-21T10:02:00+08:00");
const testApp = express();
let failFamilyOnce = false;
testApp.post("/__test__/fail-family-once", (_req, res) => {
  failFamilyOnce = true;
  res.json({ armed: true });
});
testApp.use((req, res, next) => {
  if (failFamilyOnce && req.method === "POST" && req.path === "/api/families") {
    failFamilyOnce = false;
    res
      .status(500)
      .json({ code: "SERVER_ERROR", message: "测试服务暂时不可用" });
    return;
  }
  next();
});
testApp.use(createApp(clock, new LocalWechat()));
const server = testApp.listen(
  Number(process.env.TEST_PORT ?? 4319),
  "127.0.0.1",
  () => {
    const address = server.address();
    if (address && typeof address !== "string") {
      console.log(`独立测试服务已启动 ${address.port}`);
      process.send?.({ port: address.port });
    }
  },
);
async function stop() {
  server.closeAllConnections();
  server.close();
  await db.$disconnect();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
