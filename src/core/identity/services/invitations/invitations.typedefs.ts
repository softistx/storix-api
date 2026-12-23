import {
  janusInvitationTypeDefs,
  janusTypeDefs,
} from "@softistx/janus-graphql";
import { Kind, parse, print, visit } from "graphql";

// janus-graphql ships an `acceptInvitation` that signs the invitee in with a
// password. Signing in belongs to the identity provider, so that field and its
// answer types leave the SDL (src/core/invitations declares its own).
const SIGN_IN_TYPES = new Set([
  "InvitationSignedIn",
  "InvitationSecondFactor",
  "InvitationSignIn",
  "InvitationAcceptResult",
]);
// `needsPassword` is the preview's: nobody sets a password here.
const SIGN_IN_FIELDS = new Set(["acceptInvitation", "needsPassword"]);

// The SDL of janus-graphql's invitation fields without the sign-in ones.
// codegen.ts reads it too.
export const invitationFieldTypeDefs: string = print(
  visit(parse(janusInvitationTypeDefs), {
    enter(node) {
      const named =
        node.kind === Kind.OBJECT_TYPE_DEFINITION ||
        node.kind === Kind.UNION_TYPE_DEFINITION;
      if (named && SIGN_IN_TYPES.has(node.name.value)) return null;
      const signsIn =
        node.kind === Kind.FIELD_DEFINITION &&
        SIGN_IN_FIELDS.has(node.name.value);
      return signsIn ? null : undefined;
    },
  }),
);

// The SDL of the invitation fields: `invitations`, `issueInvitation`,
// `resendInvitation`, `revokeInvitation`, `invitationPreview`. Only this folder
// imports janus. The SDL carries janus's directive declarations
// (`@authenticated`…): they do nothing here, `authorize` is the guard.
// An invitation's `role` is the workspace's `WorkspaceRole` enum (members.graphqls),
// where janus's SDL types it as a free string.
export const invitationTypeDefs: string = `${janusTypeDefs}\n${invitationFieldTypeDefs.replace(/\brole: String\b/g, "role: WorkspaceRole")}`;
