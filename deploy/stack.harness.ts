import { readFileSync } from "node:fs";
import { join } from "node:path";

// The compose file and the Dockerfile are read as text and as YAML: what the
// slice promises (routing, proxies, Redis, no published port) is pinned here
// without Docker. CI does not run Docker: the image build (with its PDF check) and `docker compose config` are run locally for the PR.
export const dir = import.meta.dir;
// Compose interpolation, written without a template-looking string.
export const v = (expr: string) => ["$", "{", expr, "}"].join("");
export const composeText = readFileSync(
  join(dir, "docker-compose.yaml"),
  "utf8",
);
export const compose = Bun.YAML.parse(composeText) as {
  services: Record<
    string,
    {
      ports?: unknown;
      profiles?: string[];
      depends_on?: Record<string, { condition: string }>;
      environment?: Record<string, string>;
      volumes?: {
        type: string;
        source: string;
        target: string;
        read_only?: boolean;
        bind?: { create_host_path?: boolean };
      }[];
      labels?: string[];
      networks?: string[];
      secrets?: string[];
      deploy?: { resources?: { limits?: { cpus?: string; memory?: string } } };
      healthcheck?: {
        start_period?: string;
        test?: string[];
        interval?: string;
        start_interval?: string;
      };
    }
  >;
  networks: Record<string, { external?: boolean }>;
};
export const apiEnv = (compose.services["api"]?.environment ?? {}) as Record<
  string,
  string
>;
