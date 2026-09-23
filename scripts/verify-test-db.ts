import "dotenv/config";
import { PrismaClient } from "@prisma/client";
const target = new URL(process.env.TEST_DATABASE_URL ?? "http://invalid");
if (
  target.hostname !== "127.0.0.1" ||
  target.port !== "54330" ||
  target.pathname !== "/mifeng_test"
)
  throw new Error("Independent test database required");
target.searchParams.set("connect_timeout", "3");
const db = new PrismaClient({ datasourceUrl: target.toString() });
async function main() {
  try {
    await db.$queryRaw`SELECT 1`;
    console.log("独立测试库连接正常");
  } catch {
    console.error("独立测试库不可达或身份验证失败；未执行数据准备。");
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
void main();
