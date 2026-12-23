import { stat } from "node:fs/promises";
import {
  checkEndpoint,
  createWebPushSender,
  loadVapidKeyFile,
} from "@softistx/push";
import type { NoticeCentreDeps } from "../modules/notifications/public";

// The push services of the browsers; a subscription elsewhere is refused.
export const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "*.push.services.mozilla.com",
  "web.push.apple.com",
  "*.notify.windows.com",
];

// A missing path, or one that is not a regular file (compose mounts /dev/null
// when the host has no key), means no Web Push. A regular file that is not a
// valid key stops the start-up.
async function isKeyFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return false;
    throw error;
  }
}

// Web Push over the VAPID key pair of `VAPID_KEYS_FILE`; `undefined` without
// one.
export async function serverPush(
  path: string | undefined,
): Promise<NoticeCentreDeps["push"]> {
  if (!path || !(await isKeyFile(path))) return undefined;
  const keyRing = await loadVapidKeyFile(path);
  if (!keyRing) return undefined;
  const hosts = { allowedHosts: PUSH_HOSTS };
  const { kid, publicKey } = keyRing.current;
  return {
    push: {
      sender: await createWebPushSender({ keyRing, ...hosts }),
      keys: { current: { kid, publicKey } },
    },
    checkEndpoint: (endpoint) => checkEndpoint(endpoint, hosts),
  };
}
