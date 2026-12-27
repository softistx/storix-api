import { createApp } from "./app";
import { identity } from "./config/auth";
import { autoSyncOf } from "./config/auto-sync";
import { boot } from "./config/boot";
import { connection } from "./config/db";
import { env } from "./config/env";
import { startMailer } from "./config/mailer";
import { operatorsOf } from "./config/operators";
import { serverPush } from "./config/push";

const translations = await boot(connection.client.db(env.MONGO_CORE_DATABASE), {
  autoMigrate: Bun.env["NODE_ENV"] !== "production",
  ...(autoSyncOf(Bun.env["NODE_ENV"] === "production", env.MONGO_AUTO_SYNC) && {
    identity,
  }),
});
await startMailer();
const push = await serverPush(env.VAPID_KEYS_FILE);
// The indexes the operators and the platform log stand on, before any write.
const operators = operatorsOf(identity, { translations });
await operators.prepare();
await operators.log.prepare();
createApp({ translations, push, operators }).listen({ port: env.PORT });
console.log(`storix-api listening on :${env.PORT}`);
