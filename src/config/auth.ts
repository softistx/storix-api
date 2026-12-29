import { clavixInvitees } from "../core/identity/services/clavix/clavix.invitees";
import { createJanusDirectory } from "../core/identity/services/identity.janus";
import { joinWorkspace, resumeJoin } from "../core/invitations";
import { membersMongo } from "../core/members";
import { environmentClavixMachine } from "./clavix";
import { environmentClavixProvider } from "./clavix.provider";
import { core } from "./db";
import { env } from "./env";
import { lazyMailer } from "./mailer";
import { members } from "./wiring";

// The identity the server runs: requests are authenticated by the identity
// provider; janus over the core database stays the directory of accounts and
// the store of invitations, their mails through the mail transport, an invitee
// made at the provider when one is configured, and an accepted invitation adding
// its account to the workspace. With `src/core/identity`, the only place that
// imports janus (`bun run deps:check`).
const machine = environmentClavixMachine();

const directory = createJanusDirectory({
  db: core.db,
  mailer: lazyMailer(),
  uiOrigin: env.UI_ORIGIN,
  mailFrom: env.MAIL_FROM,
  totpKeys: env.TOTP_KEYS,
  onAcceptedInvitation: (accepted) =>
    joinWorkspace(membersMongo(core), accepted, members),
  onUnjoinedInvitation: (accepted) =>
    resumeJoin(membersMongo(core), accepted, members),
  ...(machine && { provisionInvitee: clavixInvitees(machine) }),
});

const provider = environmentClavixProvider(
  directory.accounts,
  machine,
  directory.identity.accounts,
);

export const identity = {
  ...directory.identity,
  authenticate: provider.authenticate,
  client: provider.client,
};

export const webhooks = provider.webhooks;
export const pictures = provider.pictures;
