import type { Operators, PlatformLog } from "@softistx/alxia-operators";

// What the console asks of the app: the operators of the platform and the log
// their actions are recorded in (src/config/operators.ts).
export interface PlatformOperators extends Operators {
  log: PlatformLog;
}
