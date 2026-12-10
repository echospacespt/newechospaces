import { Router } from "express";
import ngeohash from "ngeohash";
import { z } from "zod";
import { pool } from "../../config/database";
import { env } from "../../config/env";
import { requireAuth } from "../../shared/middleware/auth-middleware";
import { calculateCurrentEnergy, getEnergyLevel, resolveEchoStatus } from "../../shared/utils/energy";

export const echosRouter = Router();

const createEchoSchema = z.object({
  content: z.string().trim().min(1).max(500),
  emotion: z.enum([
    "FELIZ",
    "TRISTE",
    "INSPIRADO",
    "NOSTALGICO",
    "CURIOSO",
    "ENTUSIASMADO",
    "ENAMORADO",
    "PREOCUPADO",
    "NEUTRO",
  ]),
  visibility: z.enum(["PUBLIC", "PRIVATE"]).default("PUBLIC"),
  radiusMeters: z.number().int().min(100).max(500).default(env.echoRadiusDefaultMeters),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

// POST /api/v1/echos
echosRouter.post("/", requireAuth, async (req, res) => {
  const parsed = createEchoSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
  }

  const { content, emotion, visibility, radiusMeters, latitude, longitude } = parsed.data;
  const geohash = ngeohash.encode(latitude, longitude, 9);

  const result = await pool.query(
    `INSERT INTO echos (
      author_id, content, emotion, visibility, radius_meters,
      latitude, longitude, geohash, location, initial_energy, current_energy, last_energy_at, status
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, ST_SetSRID(ST_MakePoint($7, $6), 4326)::geography, $9, $9, NOW(), 'ACTIVE')
    RETURNING id, author_id, content, emotion, visibility, radius_meters, geohash, initial_energy, current_energy, status, created_at`,
    [req.auth!.userId, content, emotion, visibility, radiusMeters, latitude, longitude, geohash, env.echoInitialEnergy]
  );

  return res.status(201).json({ echo: result.rows[0] });
});

// GET /api/v1/echos/nearby?lat=...&lng=...&radius=5000&emotion=...
echosRouter.get("/nearby", requireAuth, async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const maxRadius = Math.min(Number(req.query.radius ?? env.mapMaxSearchRadiusMeters), env.mapMaxSearchRadiusMeters);
  const emotion = req.query.emotion ? String(req.query.emotion) : null;
  const q = req.query.q ? `%${String(req.query.q).trim()}%` : null;

  if (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: "INVALID_COORDINATES" });
  }

  const queryRes = await pool.query(
    `SELECT
       e.id, e.author_id, u.username AS author_username,
       e.content, e.emotion, e.visibility, e.radius_meters,
       e.latitude, e.longitude, e.geohash,
       e.current_energy, e.last_energy_at, e.expired_at, e.status,
       e.likes_count, e.comments_count, e.created_at,
       ST_Distance(e.location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS distance_meters
     FROM echos e
     JOIN users u ON u.id = e.author_id
     WHERE e.status IN ('ACTIVE', 'EXPIRED')
       AND ST_DWithin(e.location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3)
       AND ST_Distance(e.location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) <= e.radius_meters
       AND ($4::text IS NULL OR e.emotion = $4)
       AND ($5::text IS NULL OR e.content ILIKE $5)
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $6 AND b.blocked_id = e.author_id)
            OR (b.blocker_id = e.author_id AND b.blocked_id = $6)
       )
       AND (
         e.visibility = 'PUBLIC'
         OR e.author_id = $6
         OR EXISTS (
           SELECT 1 FROM user_follows f
           WHERE f.follower_id = $6 AND f.following_id = e.author_id AND f.status = 'APPROVED'
         )
       )
     ORDER BY distance_meters ASC
     LIMIT 100`,
    [lng, lat, maxRadius, emotion, q, req.auth!.userId]
  );

  const now = new Date();
  const items = queryRes.rows
    .map((row) => {
      const energy = calculateCurrentEnergy(row.current_energy, new Date(row.last_energy_at), now);
      const status = resolveEchoStatus(energy, row.expired_at ? new Date(row.expired_at) : null, now);
      return {
        id: row.id,
        authorId: row.author_id,
        authorUsername: row.author_username,
        content: row.content,
        emotion: row.emotion,
        visibility: row.visibility,
        radiusMeters: row.radius_meters,
        latitude: row.latitude,
        longitude: row.longitude,
        geohash: row.geohash,
        energy,
        energyLevel: getEnergyLevel(energy),
        status,
        likesCount: row.likes_count,
        commentsCount: row.comments_count,
        distanceMeters: Math.round(Number(row.distance_meters)),
        createdAt: row.created_at,
      };
    })
    .filter((item) => item.status !== "ARCHIVED");

  return res.json({ count: items.length, echos: items });
});

// POST /api/v1/echos/:echoId/boost
echosRouter.post("/:echoId/boost", requireAuth, async (req, res) => {
  const { echoId } = req.params;
  const lat = Number(req.body?.latitude);
  const lng = Number(req.body?.longitude);

  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    return res.status(400).json({ error: "INVALID_COORDINATES" });
  }

  const echoRes = await pool.query(
    `SELECT e.*, ST_Distance(e.location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS distance_meters
     FROM echos e WHERE e.id = $3`,
    [lng, lat, echoId]
  );
  const echo = echoRes.rows[0];
  if (!echo) {
    return res.status(404).json({ error: "ECHO_NOT_FOUND" });
  }

  if (Number(echo.distance_meters) > echo.radius_meters) {
    return res.status(403).json({ error: "OUT_OF_RANGE", message: "Precisas de estar dentro da área geográfica do Echo." });
  }

  const currentEnergy = calculateCurrentEnergy(echo.current_energy, new Date(echo.last_energy_at));
  if (currentEnergy <= 0 || echo.status !== "ACTIVE") {
    return res.status(400).json({ error: "ECHO_NOT_ACTIVE", message: "Apenas Echos ativos podem receber boost." });
  }

  if (currentEnergy >= env.echoMaxEnergy) {
    return res.status(400).json({ error: "MAX_ENERGY_REACHED", message: "O Echo já atingiu a energia máxima (100)." });
  }

  try {
    await pool.query(
      "INSERT INTO echo_boosts (echo_id, user_id, boost_amount) VALUES ($1, $2, $3)",
      [echoId, req.auth!.userId, env.echoBoostAmount]
    );
  } catch {
    return res.status(409).json({ error: "ALREADY_BOOSTED", message: "Já deste boost a este Echo." });
  }

  const nextEnergy = Math.min(env.echoMaxEnergy, currentEnergy + env.echoBoostAmount);
  await pool.query(
    "UPDATE echos SET current_energy = $1, last_energy_at = NOW() WHERE id = $2",
    [nextEnergy, echoId]
  );

  return res.json({ echoId, energy: nextEnergy, energyLevel: getEnergyLevel(nextEnergy) });
});
