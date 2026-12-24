import { type Budget, budgetExceeded, type Usage } from "@softistx/ai-core";
import type { FilesMongo } from "../models";

// A workspace's month of AI, one row per UTC month. Units are files.
export interface AiMonth {
  files: number;
  inputTokens: number;
  outputTokens: number;
}

export async function aiMonth(
  mongo: FilesMongo,
  month: string,
): Promise<AiMonth> {
  const row = await mongo.db.aiUsage.findFirst({ month });
  return {
    files: row?.files ?? 0,
    inputTokens: row?.inputTokens ?? 0,
    outputTokens: row?.outputTokens ?? 0,
  };
}

// The port of `@softistx/ai-core` over that row: the reservation is one
// conditional update, so concurrent ones never pass the cap.
export function aiBudget(
  mongo: FilesMongo,
  period: { month: string; cap: number },
): Budget {
  const { month, cap } = period;
  const usage = mongo.db.aiUsage.raw;
  return {
    async reserve(units) {
      const now = new Date();
      await usage.updateOne(
        { month },
        {
          $setOnInsert: {
            files: 0,
            inputTokens: 0,
            outputTokens: 0,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
      const taken = await usage.updateOne(
        { month, files: { $lte: cap - units } },
        { $inc: { files: units }, $set: { updatedAt: now } },
      );
      if (taken.matchedCount === 0) {
        const { files } = await aiMonth(mongo, month);
        throw budgetExceeded(units, Math.max(0, cap - files));
      }
      let recorded = false;
      return {
        async record(actualUnits) {
          if (recorded) return;
          recorded = true;
          await usage.updateOne(
            { month },
            { $inc: { files: actualUnits - units } },
          );
        },
      };
    },
  };
}

export async function addTokens(
  mongo: FilesMongo,
  month: string,
  spent: Usage,
): Promise<void> {
  await mongo.db.aiUsage.raw.updateOne(
    { month },
    {
      $inc: {
        inputTokens: spent.inputTokens,
        outputTokens: spent.outputTokens,
      },
    },
  );
}
