import type { Resolvers } from "@/generated/graphql/resolvers";
import { operatorsResolvers } from "./operators.resolver";
import { platformWorkspacesResolvers } from "./workspaces.resolver";

export const platformResolvers: Resolvers = {
  ...operatorsResolvers.fields,
  Query: {
    ...operatorsResolvers.Query,
    ...platformWorkspacesResolvers.Query,
  },
  Mutation: {
    ...operatorsResolvers.Mutation,
    ...platformWorkspacesResolvers.Mutation,
  },
};
