import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
} from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import {
  endpoints,
  ErrorResponse,
  type Endpoint,
} from "../Backend/src/contracts";
import { writeFileSync } from "node:fs";
const r = new OpenAPIRegistry();
r.registerComponent("securitySchemes", "session", {
  type: "http",
  scheme: "bearer",
});
for (const [name, e] of Object.entries(endpoints) as [string, Endpoint][]) {
  const params = Object.fromEntries(
    [...e.path.matchAll(/:(\w+)/g)].map((m) => [m[1]!, z.string()]),
  );
  r.registerPath({
    method: e.method,
    path: e.path.replace(/:(\w+)/g, "{$1}"),
    operationId: name,
    security: e.public ? [] : [{ session: [] }],
    request: {
      ...(Object.keys(params).length ? { params: z.object(params) } : {}),
      ...(e.body
        ? { body: { content: { "application/json": { schema: e.body } } } }
        : {}),
      ...(e.query ? { query: e.query } : {}),
    },
    responses: {
      200: {
        description: "成功",
        content: { "application/json": { schema: e.response } },
      },
      400: {
        description: "字段错误",
        content: { "application/json": { schema: ErrorResponse } },
      },
      401: {
        description: "会话失效",
        content: { "application/json": { schema: ErrorResponse } },
      },
      403: {
        description: "权限不足",
        content: { "application/json": { schema: ErrorResponse } },
      },
      409: {
        description: "状态冲突",
        content: { "application/json": { schema: ErrorResponse } },
      },
      500: {
        description: "服务异常",
        content: { "application/json": { schema: ErrorResponse } },
      },
    },
  });
}
writeFileSync(
  "docs/openapi.json",
  JSON.stringify(
    new OpenApiGeneratorV3(r.definitions).generateDocument({
      openapi: "3.0.3",
      info: { title: "蜜蜂智囊团本地 API", version: "1.0.0" },
      servers: [{ url: "http://127.0.0.1:4318/api" }],
    }),
    null,
    2,
  ) + "\n",
);
