import { mergeTypeDefs } from "@graphql-tools/merge";
import { scalarResolvers, scalarTypeDefs } from "@softistx/graphql-scalars";
import {
  constraintTypeDefs,
  withValidation,
} from "@softistx/graphql-validation";
import { createSchema } from "@softistx/graxia";
import { type PublicContext, publicResolvers } from "./public.resolvers";
import { publicTypeDefs } from "./public.typedefs";

// The schema of POST /public/graphql, built apart from the API's: nothing a
// module adds to /graphql reaches it.
export const publicSchema = withValidation(
  createSchema<PublicContext>()({
    typeDefs: mergeTypeDefs([
      scalarTypeDefs,
      constraintTypeDefs,
      publicTypeDefs,
    ]),
    resolvers: [scalarResolvers, publicResolvers],
  }),
);
