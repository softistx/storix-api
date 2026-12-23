import publicAddFile from "../../../operations/public/publicAddFile.graphql" with {
  type: "text",
};
import publicCreateFolder from "../../../operations/public/publicCreateFolder.graphql" with {
  type: "text",
};
import publicFolders from "../../../operations/public/publicFolders.graphql" with {
  type: "text",
};
import publicNodePath from "../../../operations/public/publicNodePath.graphql" with {
  type: "text",
};
import publicNodes from "../../../operations/public/publicNodes.graphql" with {
  type: "text",
};
import publicSearch from "../../../operations/public/publicSearch.graphql" with {
  type: "text",
};
import publicStorage from "../../../operations/public/publicStorage.graphql" with {
  type: "text",
};
import widgetSession from "../../../operations/public/widgetSession.graphql" with {
  type: "text",
};

// The persisted operations of POST /public/graphql, by id (their file name).
export const publicOperations: Readonly<Record<string, string>> = {
  widgetSession,
  publicNodes,
  publicFolders,
  publicNodePath,
  publicSearch,
  publicStorage,
  publicAddFile,
  publicCreateFolder,
};
