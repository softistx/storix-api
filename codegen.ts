import type { CodegenConfig } from "@graphql-codegen/cli";
import { codegenScalars } from "@softistx/graphql-scalars";
import { invitationFieldTypeDefs } from "./src/core/identity/services/invitations/invitations.typedefs";

// `bun run generate` writes, from every src/**/*.graphqls and the SDL of
// @softistx/graphql-scalars and @constraint (generated/graphql/):
// - src/generated/graphql/resolvers.ts: the schema's types and `Resolvers`,
//   whose context is the app's own (`Context`, src/http/context.ts). A module maps
//   a type to the document its collection stores with `mappers`.
// - src/generated/graphql/zod.ts: the Zod schemas of the inputs.
const janusSdl = "node_modules/@softistx/janus-graphql/graphql";
const schema = [
  "src/**/*.graphqls",
  "generated/graphql/**/*.graphqls",
  // The invitation fields and the directives they declare, as janus-graphql
  // ships them, without its password sign-in (src/core/invitations serves
  // them).
  `${janusSdl}/janus.graphqls`,
  invitationFieldTypeDefs,
];

const config: CodegenConfig = {
  schema,
  ignoreNoDocuments: true,
  generates: {
    "src/generated/graphql/resolvers.ts": {
      plugins: ["typescript", "typescript-resolvers"],
      config: {
        contextType: "@/http/context#Context",
        scalars: codegenScalars,
        useTypeImports: true,
        useIndexSignature: true,
        enumsAsTypes: true,
        mappers: {
          ErrorCatalogue: "@/core/translations/translations.load#CatalogueView",
          // `renditions` is the files module's field: the parent is the view
          // `nodeView` makes, which holds what it reads.
          File: "@/modules/nodes/public#FileNode",
          Folder: "@/modules/nodes/public#FolderNode",
          // `largestFiles` is the quotas resolver's field: the parent is the
          // view `storageView` makes.
          Storage: "@/modules/quotas/public#StorageView",
          // `nodeName` is read when asked: the parent is what `linkView` makes.
          ShareLink: "@/modules/links/public#ShareLinkView",
          // `isSelf`, `operator` and `workspace` are read when asked: the
          // parents are what `operatorView` and `logEntryView` make.
          Operator: "@/core/platform#OperatorView",
          PlatformLogEntry: "@/core/platform#LogEntryView",
          // `settings` is read when asked: the parent is what `view` makes.
          Workspace: "@/core/workspaces#WorkspaceView",
        },
      },
    },
    "src/generated/graphql/zod.ts": {
      plugins: ["@softistx/graphql-codegen-zod"],
      config: { scalarSchemas: "@softistx/graphql-scalars" },
    },
  },
};

export default config;
