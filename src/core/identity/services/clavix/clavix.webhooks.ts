import {
  type ClavixWebhookHandler,
  type ClavixWebhooks,
  type ClavixWebhooksOptions,
  clavixWebhooks,
} from "@softistx/alxia-clavix/webhooks";

export type ClavixProfileWebhooks = Pick<
  ClavixWebhooksOptions<string>,
  "secret" | "secretFile" | "dedupe" | "onLog"
> & { forget: (subject: string) => Promise<void> };

// What the provider tells of its users. Every event only drops the person's
// cached profile: the next request reads it again, so a disabled or deleted
// person is refused then. Nothing of theirs is deleted here, and no body,
// secret or address is logged.
export function clavixProfileWebhooks({
  forget,
  ...options
}: ClavixProfileWebhooks): ClavixWebhooks {
  const drop: ClavixWebhookHandler<string> = ({ event }) => forget(event.sub);
  return clavixWebhooks<string>({
    onLog: (message) => console.warn(message),
    ...options,
    resolve: (subject) => subject,
    on: {
      "user.deleted": drop,
      "user.disabled": drop,
      "user.enabled": drop,
      "user.profileUpdated": drop,
      "user.avatarChanged": drop,
      "user.avatarRemoved": drop,
    },
  });
}
