import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import "dotenv/config";
import { logger } from "../lib/logger";

// Runner de migrations mínimo: executa os arquivos .sql de /migrations em ordem
// e registra os já aplicados na tabela schema_migrations.
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL não definida");
  const pool = new Pool({ connectionString: url });
  const dir = path.resolve(process.cwd(), "migrations");
  try {
    await pool.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())",
    );
    const applied = new Set(
      (await pool.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name),
    );
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(fs.readFileSync(path.join(dir, file), "utf8"));
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        logger.info({ file }, "migration aplicada");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }
    logger.info("migrations em dia");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  logger.error({ err }, "falha ao executar migrations");
  process.exit(1);
});
