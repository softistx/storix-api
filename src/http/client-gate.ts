import { definePlugin } from "@softistx/graxia";
import {
  type DocumentNode,
  GraphQLError,
  type GraphQLSchema,
  Kind,
  TypeInfo,
  visit,
  visitWithTypeInfo,
} from "graphql";
import {
  type ClientAccess,
  clientFields,
  clientForbidden,
} from "@/core/clients";

// The first field of a document a client may not select: one that is not on the
// allow-list, or whose scope its binding lacks. Every definition is read, so an
// alias, a fragment or a second operation hides nothing.
export function refusedField(
  schema: GraphQLSchema,
  document: DocumentNode,
  client: Pick<ClientAccess, "scopes">,
): string | null {
  const types = new TypeInfo(schema);
  let refused: string | null = null;
  visit(
    document,
    visitWithTypeInfo(types, {
      [Kind.FIELD]: (node) => {
        const field = node.name.value;
        if (field === "__typename") return;
        const type = types.getParentType()?.name ?? "";
        const rule = Object.hasOwn(clientFields, type)
          ? clientFields[type]
          : undefined;
        const needed =
          rule && Object.hasOwn(rule, field) ? rule[field] : undefined;
        if (needed === true) return;
        if (needed && client.scopes.includes(needed)) return;
        refused ??= `${type}.${field}`;
      },
    }),
  );
  return refused;
}

// The gate of a machine client's operation: refused as a whole, before any
// resolver runs. A person's request is not read.
export const clientGate = definePlugin({
  name: "storix-client-gate",
  onExecute: ({ args, setResult }) => {
    const { client } = args.contextValue as { client?: ClientAccess | null };
    if (!client) return;
    const field = refusedField(args.schema, args.document, client);
    if (!field) return;
    const error = clientForbidden(field);
    // Without `http`, the refusal is a GraphQL error of a 200 answer.
    const { http: _http, ...extensions } = error.extensions;
    setResult({
      errors: [new GraphQLError(error.message, { extensions })],
    });
  },
});
