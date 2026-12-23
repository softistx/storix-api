// The owner of an app space's nodes: a binding, never an account. No account id
// holds a colon, so the two cannot meet.
const PREFIX = "client:";

export const clientOwner = (bindingId: string) => `${PREFIX}${bindingId}`;

export const isClientOwner = (id: string | null | undefined): boolean =>
  id?.startsWith(PREFIX) ?? false;

export const bindingOfOwner = (ownerId: string) => ownerId.slice(PREFIX.length);
