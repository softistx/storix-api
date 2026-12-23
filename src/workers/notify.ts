import { startNotifyWorkers } from "@softistx/notify/redis";
import type { AppRedis } from "../config/redis";
import type { NoticeCentre } from "../modules/notifications/public";

// Starts the notify workers on the app's Redis: dist/worker.js runs them.
// `stop` waits for the running jobs; call it before Redis closes.
export function startNoticesWorkers(
  redis: AppRedis,
  notices: NoticeCentre,
  options: { log?: (message: string) => void } = {},
) {
  const log = options.log ?? ((message: string) => console.warn(message));
  const queues = {
    deliver: redis.queues.notifyDeliver,
    push: redis.queues.notifyPush,
    mail: redis.queues.notifyMail,
  };
  return startNotifyWorkers(notices, queues, {
    onError: (error) => log(`notify worker: ${String(error)}`),
    // The queue and job ids only: an error message is the package's code.
    onFailed: ({ queue, id, error }) =>
      log(`notify ${queue} job ${id} failed: ${error.message}`),
  });
}
