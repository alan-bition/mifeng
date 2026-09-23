import express from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { routes } from "./routes";
import { BusinessError } from "./lib/errors";
import { clock, type Clock } from "./lib/clock";
import { adapter, type WechatAdapter } from "./wechat/adapter";
import { db } from "./services/database";
export function createApp(c: Clock = clock, w: WechatAdapter = adapter()) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));
  app.get("/health", async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
      res.json({ ok: true, mode: process.env.WECHAT_MODE });
    } catch {
      res.status(503).json({ ok: false, mode: process.env.WECHAT_MODE });
    }
  });
  app.use("/api", routes(c, w));
  app.use((_req, res) =>
    res.status(404).json({ code: "NOT_FOUND", message: "接口不存在" }),
  );
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err instanceof BusinessError) {
        res.status(err.status).json({
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        });
        return;
      }
      if (err instanceof ZodError) {
        res.status(400).json({
          code: "VALIDATION",
          message: err.issues[0]?.message ?? "请检查填写内容",
          details: err.flatten().fieldErrors,
        });
        return;
      }
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        res.status(409).json({
          code: "CONFLICT",
          message: "操作已提交或状态已变化，请刷新",
        });
        return;
      }
      res.status(500).json({
        code: "SERVER_ERROR",
        message: "服务暂时不可用，输入已保留，请稍后重试",
      });
    },
  );
  return app;
}
