// The three queues of @softistx/notify: one job per notice to plan its
// delivery, then one per push subscription and one per mail.
import { notifyQueueDefinitions } from "@softistx/notify/redis";

export const notifyDeliver = notifyQueueDefinitions.deliver;
export const notifyPush = notifyQueueDefinitions.push;
export const notifyMail = notifyQueueDefinitions.mail;
