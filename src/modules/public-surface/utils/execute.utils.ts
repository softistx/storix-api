import {
  experimentalExecuteIncrementally,
  type GraphQLSchema,
  parse,
  validate,
} from "graphql";

// Runs a persisted operation. The schema declares @defer and @stream, which
// graphql's plain `graphql()` refuses; no persisted operation uses either, so
// the answer is always one result.
export async function executeOperation(
  schema: GraphQLSchema,
  call: { source: string; variables?: Record<string, unknown> },
  contextValue: unknown,
) {
  const document = parse(call.source);
  const invalid = validate(schema, document);
  if (invalid.length > 0) return { errors: invalid };
  const result = await experimentalExecuteIncrementally({
    schema,
    document,
    variableValues: call.variables,
    contextValue,
  });
  if ("initialResult" in result)
    throw new Error("A public operation must not be incremental");
  return result;
}
