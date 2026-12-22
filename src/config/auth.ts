import { clavixInvitees } from "../core/identity/services/clavix/clavix.invitees";
import { createJanusIdentity } from "../core/identity/services/identity.janus";
import { joinWorkspace } from "../core/invitations";
import { membersMongo } from "../core/members";
import { environmentClavixMachine } from "./clavix";
import { core } from "./db";
import { env } from "./env";
import { lazyMailer } from "./mailer";
import { members } from "./wiring";

// The identity the server runs: janus over the core database, its mails through
// the mail transport, an invitee made at the identity provider when one is
// configured, and an accepted invitation adding its account to the workspace.
// With `src/core/identity`, the only place that imports janus
// (`bun run deps:check`).
const machine = environmentClavixMachine();

export const identity = createJanusIdentity({
  db: core.db,
  mailer: lazyMailer(),
  uiOrigin: env.UI_ORIGIN,
  mailFrom: env.MAIL_FROM,
  totpKeys: env.TOTP_KEYS,
  onAcceptedInvitation: (accepted) =>
    joinWorkspace(membersMongo(core), accepted, members),
  ...(machine && { provisionInvitee: clavixInvitees(machine) }),
});
