import { examBundleJsonSchema } from "@ttc/core";
import { Hono } from "hono";
import type { AppEnv } from "../auth/middleware";

export const formatRoutes = new Hono<AppEnv>();

let cached: Record<string, unknown> | undefined;

formatRoutes.get("/schema", (c) => {
  cached ??= examBundleJsonSchema();
  return c.json(cached);
});
