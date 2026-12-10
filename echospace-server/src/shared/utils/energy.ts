import { env } from "../../config/env";

export type EchoStatus = "ACTIVE" | "EXPIRED" | "ARCHIVED";

export function calculateCurrentEnergy(
  baseEnergy: number,
  lastEnergyAt: Date,
  now: Date = new Date()
): number {
  const elapsedMs = Math.max(0, now.getTime() - lastEnergyAt.getTime());
  const elapsedHours = elapsedMs / (1000 * 60 * 60);
  const decayed = baseEnergy - elapsedHours * env.echoDecayPerHour;
  return Math.max(0, Math.min(env.echoMaxEnergy, Math.floor(decayed)));
}

export function resolveEchoStatus(
  currentEnergy: number,
  expiredAt: Date | null,
  now: Date = new Date()
): EchoStatus {
  if (currentEnergy > 0) {
    return "ACTIVE";
  }
  if (!expiredAt) {
    return "EXPIRED";
  }
  const graceMs = env.echoGracePeriodHours * 60 * 60 * 1000;
  return now.getTime() - expiredAt.getTime() <= graceMs ? "EXPIRED" : "ARCHIVED";
}

export function getEnergyLevel(energy: number): "HIGH" | "MEDIUM" | "LOW" | "EXPIRED" {
  if (energy <= 0) return "EXPIRED";
  if (energy > 70) return "HIGH";
  if (energy >= 30) return "MEDIUM";
  return "LOW";
}
