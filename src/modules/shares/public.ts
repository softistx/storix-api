// The shares surface: the module, the effective role and what the guards of
// the other modules ask of it. Everything else in this folder is private.
export { sharesMongo } from "./models";
export {
  sharesModule,
  sharesOnJoined,
  sharesOnRemoved,
  sharesOnTeamDeleted,
} from "./module";
export type { GrantRole, Role, RoleNode, RoleNodeInput } from "./rules";
export { reaches, strongest } from "./rules";
export {
  dropGrants,
  dropMemberGrants,
  dropTeamGrants,
  grantedBy,
  grantedNodeIds,
  grantsOnNode,
  grantsOnNodes,
  nodeToShare,
  roleOn,
  rolesOn,
} from "./services";
export { ownerOnly } from "./shares.errors";
export { grantView } from "./utils";
