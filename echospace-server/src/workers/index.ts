import { pool } from "../config/database";
import { env } from "../config/env";

async function runMaintenanceJobs() {
  try {
    // 1. Marcar como EXPIRED os Echos ativos cuja energia chegou a 0
    await pool.query(
      `UPDATE echos
       SET status = 'EXPIRED', current_energy = 0, expired_at = NOW()
       WHERE status = 'ACTIVE'
         AND (current_energy - EXTRACT(EPOCH FROM (NOW() - last_energy_at)) / 3600.0 * $1) <= 0`,
      [env.echoDecayPerHour]
    );

    // 2. Arquivar Echos expirados após o período de graça (24 horas)
    await pool.query(
      `UPDATE echos
       SET status = 'ARCHIVED'
       WHERE status = 'EXPIRED'
         AND expired_at IS NOT NULL
         AND expired_at <= NOW() - ($1 || ' hours')::interval`,
      [env.echoGracePeriodHours]
    );

    // 3. Expirar pedidos de seguimento pendentes após 30 dias sem resposta
    await pool.query(
      `UPDATE user_follows
       SET status = 'REJECTED'
       WHERE status = 'PENDING'
         AND expires_at IS NOT NULL
         AND expires_at <= NOW()`
    );

    // 4. Anonimizar contas agendadas para eliminação cujo prazo de 30 dias terminou
    await pool.query(
      `UPDATE users
       SET email = 'deleted_' || id || '@anonymized.local',
           username = 'deleted_' || substring(id::text, 1, 8),
           password_hash = 'DELETED',
           avatar_url = NULL,
           city = NULL,
           bio = NULL,
           account_status = 'DELETED',
           updated_at = NOW()
       WHERE account_status = 'PENDING_DELETION'
         AND deletion_scheduled_for IS NOT NULL
         AND deletion_scheduled_for <= NOW()`
    );

    console.log(`[EchoSpace Worker] Maintenance cycle completed at ${new Date().toISOString()}`);
  } catch (error) {
    console.error("[EchoSpace Worker] Maintenance error:", error);
  }
}

console.log("[EchoSpace Worker] Starting background scheduler...");
runMaintenanceJobs();
setInterval(runMaintenanceJobs, 5 * 60 * 1000);
