import { describe, expect, test } from "bun:test";
import { createSchema } from "@softistx/graxia";
import { executeOperation } from "./execute.utils";

const schema = createSchema()({
  typeDefs: "type Query { hello(name: String!): String! }",
  resolvers: {
    Query: { hello: (_: unknown, { name }: { name: string }) => `Hi ${name}` },
  },
});

describe("executeOperation", () => {
  test("answers one result, on a schema that declares @defer", async () => {
    const source = "query ($name: String!) { hello(name: $name) }";

    const result = await executeOperation(
      schema,
      { source, variables: { name: "Ada" } },
      {},
    );

    expect(JSON.parse(JSON.stringify(result))).toEqual({
      data: { hello: "Hi Ada" },
    });
  });

  test("answers the errors of an operation the schema refuses", async () => {
    const result = await executeOperation(schema, { source: "{ bye }" }, {});

    expect(result.errors).toHaveLength(1);
  });
});
