// The schema of POST /public/graphql, apart from the API's own (committed as
// schema.public.graphql): only what a consumer's page may see. It never names an
// owner, a member, the workspace or anything above the token's folder.
export const publicTypeDefs = `
  enum PublicMode { READ UPLOAD }
  enum PublicFileFamily { ARCHIVE AUDIO CODE DOCUMENT IMAGE OTHER PDF PRESENTATION SPREADSHEET VIDEO }
  enum PublicFileStatus { PROCESSING READY FAILED }
  enum PublicFileScan { CLEAN PENDING UNSCANNABLE INFECTED }
  enum PublicSortBy { NAME DATE SIZE KIND }
  enum PublicSortDirection { ASC DESC }

  input PublicNodeSort {
    by: PublicSortBy = NAME
    direction: PublicSortDirection = ASC
  }

  interface PublicNode {
    id: ID!
    name: String!
    "Null for the token's folder."
    parentId: ID
    createdAt: DateTime!
    updatedAt: DateTime!
  }

  type PublicFolder implements PublicNode {
    id: ID!
    name: String!
    parentId: ID
    createdAt: DateTime!
    updatedAt: DateTime!
  }

  type PublicFile implements PublicNode {
    id: ID!
    name: String!
    parentId: ID
    createdAt: DateTime!
    updatedAt: DateTime!
    "Read through /public/media/files/<key>, and /<size> for a preview."
    key: String!
    mimeType: String!
    size: Float!
    family: PublicFileFamily!
    status: PublicFileStatus!
    "What the antivirus said of the file: null for a file never scanned."
    scan: PublicFileScan
    "Whether /public/media/files/<key>/<size> has something to show."
    hasPreviews: Boolean!
  }

  type PublicPageInfo {
    endCursor: String
    hasNextPage: Boolean!
  }

  type PublicNodeConnection {
    nodes: [PublicNode!]!
    pageInfo: PublicPageInfo!
  }

  type PublicFolderConnection {
    nodes: [PublicFolder!]!
    pageInfo: PublicPageInfo!
  }

  type PublicSession {
    mode: PublicMode!
    folder: PublicFolder!
    "The MIME types the token takes; empty means any."
    accept: [String!]!
    maxBytes: Float
    maxFiles: Int
    expiresAt: DateTime!
  }

  "What this token has added, against its own limits."
  type PublicStorage {
    usedFiles: Int!
    usedBytes: Float!
    maxFiles: Int
    maxBytes: Float
  }

  type Query {
    widgetSession: PublicSession!
    publicNodes(
      folderId: ID
      sort: PublicNodeSort
      first: Int! = 50 @constraint(min: 1, max: 100)
      after: String @constraint(maxLength: 500)
    ): PublicNodeConnection!
    publicFolders(
      folderId: ID
      first: Int! = 50 @constraint(min: 1, max: 100)
      after: String @constraint(maxLength: 500)
    ): PublicFolderConnection!
    "From the token's folder down to the node, both included."
    publicNodePath(nodeId: ID): [PublicNode!]!
    publicSearch(
      query: String! @constraint(maxLength: 200)
      folderId: ID
      first: Int! = 20 @constraint(min: 1, max: 50)
      after: String @constraint(maxLength: 500)
    ): PublicNodeConnection!
    publicStorage: PublicStorage!
  }

  type Mutation {
    "Adds an object this token uploaded to /public/media/files."
    publicAddFile(
      key: String! @constraint(minLength: 1, maxLength: 500)
      name: String! @constraint(minLength: 1, maxLength: 255)
      parentId: ID
    ): PublicFile!
    publicCreateFolder(
      name: String! @constraint(minLength: 1, maxLength: 255)
      parentId: ID
    ): PublicFolder!
  }
`;
