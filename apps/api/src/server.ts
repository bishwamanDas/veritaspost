import { buildApp } from "./app";
import { disconnectPrisma } from "./lib/prisma";

async function main(): Promise<void> {
  const app = await buildApp();
  const port = Number(process.env.PORT || 4000);
  const host = process.env.HOST || "0.0.0.0";

  let shuttingDown = false;
  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ event: "shutdown", signal });
    try {
      await app.close();
    } catch (err) {
      app.log.error({ event: "shutdown-app-close-error", err });
    } finally {
      await disconnectPrisma().catch(() => undefined);
    }
    process.exit(0);
  }

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    app.log.error({ event: "unhandled-rejection", reason });
  });
  process.on("uncaughtException", (err) => {
    app.log.error({ event: "uncaught-exception", err });
  });

  await app.listen({ port, host });
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "api-startup-failed", error: err instanceof Error ? err.message : String(err) }));
  process.exit(1);
});
