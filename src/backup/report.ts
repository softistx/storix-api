import { safeError } from "./errors";

export type Print = (line: string) => void;

export interface PartDone {
  overSize?: boolean;
  [detail: string]: unknown;
}

// One part, alone: its failure is its line, never another part's.
export async function reportPart(
  print: Print,
  command: string,
  part: string,
  run: () => Promise<PartDone>,
) {
  try {
    const done = await run();
    print(
      JSON.stringify({
        command,
        part,
        ok: true,
        ...done,
        ...(done.overSize && {
          warning: "the backups kept are over the size limit",
        }),
      }),
    );
    return true;
  } catch (error) {
    print(
      JSON.stringify({ command, part, ok: false, error: safeError(error) }),
    );
    return false;
  }
}
