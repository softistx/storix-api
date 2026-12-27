import { main } from "../backup/main";
import { removeTempDirs } from "../backup/temp";

// The encrypted backups kept on the server, run once
// (`bun dist/scripts/local-backup.js backup|drill|restore`) by the compose
// service `local-backup`, from cron (docs/deployment.md, "Backup kept on the
// server").
for (const [signal, code] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
] as const) {
  process.on(signal, () => {
    removeTempDirs();
    process.exit(code);
  });
}

process.exit(await main(process.argv.slice(2), process.env));
