import { serverAi } from "./config/ai";
import { identity } from "./config/auth";
import { bucket } from "./config/bucket";
import { closeDatabases, core } from "./config/db";
import { env } from "./config/env";
import { serverMailer, startMailer } from "./config/mailer";
import { noticesOf } from "./config/notices";
import { serverPush } from "./config/push";
import { appRedis, closeQueues } from "./config/redis";
import { loadTranslations } from "./core/translations/translations.load";
import { settingsOf, workspacesMongo } from "./core/workspaces";
import {
  type AiAnnounce,
  type AiSettingsOf,
  enqueueAi,
  readPdfText,
} from "./modules/files/public";
import { startAiWorker } from "./workers/ai";
import { startExtractionWorker } from "./workers/extraction";
import { startMailsWorker } from "./workers/mails";
import { startNoticesWorkers } from "./workers/notify";
import { startRenditionsWorker } from "./workers/renditions";

// The background jobs as their own process (dist/worker.js): today the
// renditions (`thumb` and `preview` of pictures and PDFs), the text extraction
// and the notification deliveries (mail and Web Push). It needs the same MONGO_URI, REDIS_URL, S3_*,
// MAIL_* and VAPID_KEYS_FILE as the server. Any number may run; each job goes to
// one of them. SIGTERM and SIGINT stop it gracefully: the running jobs
// get 20 seconds to finish, then Redis and Mongo close.
if (appRedis === undefined) {
  console.error("the worker needs REDIS_URL");
  process.exit(1);
}
if (bucket === undefined) {
  console.error("the worker needs S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY");
  process.exit(1);
}
// Without a provider nothing is ever queued and no AI worker starts.
const provider = serverAi();
const queue = appRedis.queues.ai;
const aiSettings: AiSettingsOf = (id) => settingsOf(workspacesMongo(core), id);
const announce: AiAnnounce | undefined =
  provider && ((id, key) => enqueueAi(queue, aiSettings, id, key));
startRenditionsWorker(appRedis, bucket, announce && { announce });
console.log("renditions worker started");
startExtractionWorker(appRedis, bucket, readPdfText, announce && { announce });
console.log("extraction worker started");
if (provider) {
  startAiWorker(appRedis, bucket, provider.adapter, aiSettings);
  console.log(`ai worker started: ${provider.provider}`);
}
await startMailer();
startMailsWorker(appRedis, serverMailer(), env.MAIL_FROM);
console.log("mails worker started");
const notices = noticesOf(identity, {
  translations: await loadTranslations(core),
  push: await serverPush(env.VAPID_KEYS_FILE),
});
const noticesWorkers = startNoticesWorkers(appRedis, notices);
console.log("notify workers started");

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  try {
    await noticesWorkers.stop({ grace: "20s" });
    await closeQueues({ grace: "20s" });
  } finally {
    try {
      await closeDatabases();
    } finally {
      process.exit(0);
    }
  }
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
