import "dotenv/config";
import { createApp } from "./app";
import { clock } from "./lib/clock";
import { adapter } from "./wechat/adapter";
import { runReminders } from "./jobs/reminders";
import { db } from "./services/database";
const w = adapter();
const port = Number(process.env.PORT ?? 4318);
const server = createApp(clock, w).listen(
  port,
  process.env.HOST ?? "127.0.0.1",
  () =>
    console.log(
      `蜜蜂本地服务已启动，端口 ${port}；微信模式 ${process.env.WECHAT_MODE}`,
    ),
);
let running = false;
const job = setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await runReminders(clock, w);
  } catch {
    console.error("提醒调度失败；请检查数据库连接。");
  } finally {
    running = false;
  }
}, 10000);
async function stop() {
  clearInterval(job);
  server.close();
  await db.$disconnect();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
