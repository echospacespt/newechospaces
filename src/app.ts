import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env";
import { pool } from "./config/database";
import { redis } from "./config/redis";
import { authRouter } from "./modules/auth/auth.routes";
import { echosRouter } from "./modules/echos/echos.routes";

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get(`${env.apiPrefix}/health`, async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    await redis.ping();
    return res.json({ status: "ok", service: "echospace-api", timestamp: new Date().toISOString() });
  } catch (err) {
    return res.status(503).json({ status: "degraded", error: (err as Error).message });
  }
});

app.use(`${env.apiPrefix}/auth`, authRouter);
app.use(`${env.apiPrefix}/echos`, echosRouter);

app.listen(env.port, () => {
  console.log(`[EchoSpace API] Running on port ${env.port} (${env.nodeEnv})`);
});
