import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { redis } from "../../config/redis";
import { pool } from "../../config/database";

export interface AuthPayload {
  userId: string;
  sessionId: string;
  role: "USER" | "MODERATOR" | "ADMIN";
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthPayload;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      return res.status(401).json({ error: "UNAUTHORIZED", message: "Token de autenticação em falta." });
    }

    const token = header.slice(7);
    const decoded = jwt.verify(token, env.jwtAccessSecret) as AuthPayload;

    // Verificar expiração por inatividade (30 min) no Redis
    const sessionKey = `session:${decoded.sessionId}`;
    const sessionExists = await redis.exists(sessionKey);
    if (!sessionExists) {
      return res.status(401).json({ error: "SESSION_EXPIRED", message: "Sessão expirada por inatividade." });
    }

    // Verificar estado atual da conta na base de dados
    const userRes = await pool.query(
      "SELECT role, account_status, suspended_until FROM users WHERE id = $1",
      [decoded.userId]
    );
    const user = userRes.rows[0];
    if (!user) {
      return res.status(401).json({ error: "INVALID_ACCOUNT", message: "Conta inexistente." });
    }

    if (user.account_status === "BLOCKED" || user.account_status === "PENDING_DELETION" || user.account_status === "DELETED") {
      return res.status(403).json({ error: "ACCOUNT_RESTRICTED", message: "Conta impedida de aceder à plataforma." });
    }

    if (user.account_status === "SUSPENDED" && user.suspended_until && new Date(user.suspended_until) > new Date()) {
      return res.status(403).json({ error: "ACCOUNT_SUSPENDED", suspendedUntil: user.suspended_until });
    }

    // Renovar janela de inatividade de 30 minutos
    await redis.expire(sessionKey, env.sessionIdleTimeoutMinutes * 60);

    req.auth = {
      userId: decoded.userId,
      sessionId: decoded.sessionId,
      role: user.role,
    };

    return next();
  } catch {
    return res.status(401).json({ error: "INVALID_TOKEN", message: "Token inválido ou expirado." });
  }
}
