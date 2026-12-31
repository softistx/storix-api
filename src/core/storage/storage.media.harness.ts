import { afterAll, beforeAll, beforeEach } from "bun:test";
import { startTestRedis, type TestRedis } from "@softistx/redis/testing";
import { startTestS3, type TestS3 } from "@softistx/s3/testing";
import { RedisClient } from "bun";
import { world } from "../../../test/workspaces.harness";
import { createUploadLimit, openBucket } from "./index";
import {
  type MediaState,
  mediaRequests,
} from "./storage.media.requests.harness";

export { text } from "./storage.media.requests.harness";

const BUCKET = "storix-spec";

// Through the real routes (`app.fetch`) on a real SeaweedFS and Redis: the
// hooks of one spec file, and the calls its tests make.
export function mediaWorld() {
  const state = {} as MediaState;
  mediaHooks(state);
  return { state, ...mediaRequests(state) };
}

function mediaHooks(state: MediaState) {
  let s3: TestS3;
  let redis: TestRedis;
  let client: RedisClient;

  beforeAll(async () => {
    s3 = await startTestS3();
    await s3.createBucket(BUCKET);
    redis = await startTestRedis();
    client = new RedisClient(redis.uri);
    state.bucket = openBucket({
      bucket: BUCKET,
      accessKeyId: s3.accessKeyId,
      secretAccessKey: s3.secretAccessKey,
      endpoint: s3.endpoint,
      region: s3.region,
    });
    state.w = await world({
      media: {
        bucket: state.bucket,
        limit: createUploadLimit(client, { limit: 3, per: 60_000, burst: 3 }),
      },
    });
    // Two workspaces with their own owners, made once: provisioning a
    // workspace database costs about a second, and the tests only need one
    // that is theirs.
    [state.wsA, state.wsB] = [
      await state.w.workspaceOf(),
      await state.w.workspaceOf(),
    ];
  }, 300_000);
  afterAll(async () => {
    client?.close();
    await redis?.stop();
    await s3?.stop();
  });
  beforeEach(() => redis.reset());
}
