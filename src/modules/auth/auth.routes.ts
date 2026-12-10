import { Router } from "express";
import argon2 from "argon2";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { pool } from "../../config/database";
import { redis } from "../../config/redis";
import { env } from "../../config/env";
import { requireAuth } from "../../shared/middleware/auth-middleware";

export const authRouter = Router();

const passwordSchema = z
  .string()
  .min(8, "A password deve ter pelo menos 8 caracteres")
  .regex(/[A-Z]/, "A password deve incluir pelo menos 1 letra maiúscula")
  .regex(/[a-z]/, "A password deve incluir pelo menos 1 letra minúscula")
  .regex(/[0-9]/, "A password deve incluir pelo menos 1 número");

const registerSchema = z.object({
  email: z.string().email().max(255),
  username: z.string().min(3).max(30),
  password: passwordSchema,
  termsAccepted: z.literal(true),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  rememberMe: z.boolean().optional().default(false),
});

// POST /api/v1/auth/register
authRouter.post("/register", async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
  }

  const { email, username, password } = parsed.data;
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedUsername = username.trim();

  const existing = await pool.query(
    "SELECT id FROM users WHERE lower(email) = $1 OR lower(username) = lower($2)",
    [normalizedEmail, normalizedUsername]
  );
  if (existing.rows.length > 0) {
    return res.status(409).json({ error: "ALREADY_EXISTS", message: "Email ou nome público já registado." });
  }

  const passwordHash = await argon2.hash(password);
  const userResult = await pool.query(
    `INSERT INTO users (email, password_hash, username, account_status, terms_accepted_at)
     VALUES ($1, $2, $3, 'PENDING_VERIFICATION', NOW())
     RETURNING id, email, username, account_status, created_at`,
    [normalizedEmail, passwordHash, normalizedUsername]
  );

  const user = userResult.rows[0];
  const rawVerifyToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawVerifyToken).digest("hex");

  await pool.query(
    `INSERT INTO auth_tokens (user_id, token_hash, purpose, expires_at)
     VALUES ($1, $2, 'EMAIL_VERIFY', NOW() + INTERVAL '24 hours')`,
    [user.id, tokenHash]
  );

  // Nota: Em produção, enviar rawVerifyToken por email via serviço SMTP/transacional
  return res.status(201).json({
    message: "Conta criada. Confirma o teu email antes de iniciar sessão.",
    user,
    ...(env.nodeEnv !== "production" ? { devVerifyToken: rawVerifyToken } : {}),
  });
});

// POST /api/v1/auth/verify-email
authRouter.post("/verify-email", async (req, res) => {
  const token = String(req.body?.token ?? "");
  if (!token) {
    return res.status(400).json({ error: "TOKEN_REQUIRED" });
  }

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const tokenRes = await pool.query(
    `SELECT id, user_id FROM auth_tokens
     WHERE token_hash = $1 AND purpose = 'EMAIL_VERIFY' AND used_at IS NULL AND expires_at > NOW()`,
    [tokenHash]
  );

  if (tokenRes.rows.length === 0) {
    return res.status(400).json({ error: "INVALID_OR_EXPIRED_TOKEN" });
  }

  const record = tokenRes.rows[0];
  await pool.query("UPDATE auth_tokens SET used_at = NOW() WHERE id = $1", [record.id]);
  await pool.query(
    "UPDATE users SET email_verified = TRUE, account_status = 'ACTIVE', updated_at = NOW() WHERE id = $1",
    [record.user_id]
  );

  return res.json({ message: "Email confirmado com sucesso." });
});

// POST /api/v1/auth/login
authRouter.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const lockKey = `login_lock:${email}`;
  const attemptsKey = `login_attempts:${email}`;

  if (await redis.exists(lockKey)) {
    return res.status(429).json({
      error: "ACCOUNT_TEMP_LOCKED",
      message: `Demasiadas tentativas falhadas. Tenta novamente dentro de ${env.loginLockoutMinutes} minutos.`,
    });
  }

  const userRes = await pool.query(
    "SELECT id, email, username, password_hash, role, account_status, email_verified, suspended_until FROM users WHERE lower(email) = $1",
    [email]
  );
  const user = userRes.rows[0];

  const validPassword = user ? await argon2.verify(user.password_hash, parsed.data.password) : false;
  if (!user || !validPassword) {
    const attempts = await redis.incr(attemptsKey);
    if (attempts === 1) {
      await redis.expire(attemptsKey, env.loginLockoutMinutes * 60);
    }
    if (attempts >= env.loginMaxAttempts) {
      await redis.set(lockKey, "1", "EX", env.loginLockoutMinutes * 60);
      await redis.del(attemptsKey);
    }
    return res.status(401).json({ error: "INVALID_CREDENTIALS", message: "Email ou palavra-passe inválidos." });
  }

  await redis.del(attemptsKey);

  if (!user.email_verified || user.account_status === "PENDING_VERIFICATION") {
    return res.status(403).json({ error: "EMAIL_NOT_VERIFIED", message: "Confirma o teu email antes de entrar." });
  }

  if (user.account_status === "BLOCKED" || user.account_status === "PENDING_DELETION" || user.account_status === "DELETED") {
    return res.status(403).json({ error: "ACCOUNT_RESTRICTED", message: "Esta conta não pode iniciar sessão." });
  }

  const sessionId = crypto.randomUUID();
  const idleTtlSeconds = env.sessionIdleTimeoutMinutes * 60;
  await redis.set(`session:${sessionId}`, user.id, "EX", idleTtlSeconds);

  const accessToken = jwt.sign(
    { userId: user.id, sessionId, role: user.role },
    env.jwtAccessSecret,
    { expiresIn: `${env.accessTokenTtlMinutes}m` }
  );

  const refreshExpiresDays = parsed.data.rememberMe ? env.rememberMeMaxDays : 1;
  const refreshToken = jwt.sign(
    { userId: user.id, sessionId, type: "refresh" },
    env.jwtRefreshSecret,
    { expiresIn: `${refreshExpiresDays}d` }
  );

  return res.json({
    accessToken,
    refreshToken,
    idleTimeoutMinutes: env.sessionIdleTimeoutMinutes,
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
    },
  });
});

// POST /api/v1/auth/logout
authRouter.post("/logout", requireAuth, async (req, res) => {
  if (req.auth?.sessionId) {
    await redis.del(`session:${req.auth.sessionId}`);
  }
  return res.json({ message: "Sessão terminada." });
});
