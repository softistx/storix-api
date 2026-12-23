// The nodes surface: the module, and what the `files` module records a file
// with. Everything else in this folder is private.

export { ownerOf, rolesLoadersOf } from "./data-loaders";
export type { NodeDoc, NodeState, NodesMongo } from "./models";
export { nodesMongo } from "./models";
export { nodesModule, nodesOnHandover, nodesOnJoin } from "./module";
export {
  cycle,
  moveTooLarge,
  named,
  nameTaken,
  nodeNotFound,
  rootLocked,
  tooDeep,
} from "./nodes.errors";
export { nodeRoleFields } from "./nodes.roles.resolver";
export type { FileFamily } from "./rules";
export {
  checkName,
  decodeCursor,
  encodeCursor,
  familyOf,
  MAX_DEPTH,
  MAX_MOVE_NODES,
} from "./rules";
export type { NewFile, OnConflict } from "./services";
export {
  assertMovable,
  createFolder,
  ensureRoot,
  folderFor,
  freeName,
  insertFile,
  listChildren,
  listNodes,
  lockTree,
  lockTreesOf,
  moveOne,
  nodeFor,
  ownedFolder,
  ownedNode,
  pathTo,
  sameNameSibling,
} from "./services";
export {
  copyName,
  depthOf,
  type FileNode,
  type FolderNode,
  fileView,
  nameOf,
  nodeView,
  recordFolderCreate,
  roleNodeOf,
  sessionOf,
} from "./utils";
