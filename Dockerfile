# syntax=docker/dockerfile:1.10
# Bun bundles the app and its dependencies into dist/server.js, and the
# background jobs into dist/worker.js (run it as a second container with
# `bun --no-install dist/worker.js`; the SDL files are
# imported as text by the module manifests): the image holds dist/ and no
# TypeScript. Two packages stay out of the bundle and are copied as they are:
# pdfjs-dist, which loads its worker, fonts and character maps from its own
# folder at run time, and @napi-rs/canvas, which it draws with. Pinned to Bun 1.5.0 exactly, moved together
# with ci.yml's setup-bun and @types/bun.

FROM oven/bun:1.5.0 AS build
WORKDIR /app
# The in-memory Mongo and Redis are for the specs only: no binary download, no
# compilation (the image has no make).
ENV MONGOMS_DISABLE_POSTINSTALL=1 \
    REDISMS_DISABLE_POSTINSTALL=1
COPY package.json bun.lock* bunfig.toml* ./
RUN --mount=type=secret,id=npm_read,env=NPM_SOFTISTX_READ_TOKEN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/pdfjs-dist ./node_modules/pdfjs-dist
COPY --from=build /app/node_modules/@napi-rs ./node_modules/@napi-rs
# Where the on-host backup job writes: a named volume mounted there takes this
# owner and mode on first use.
RUN mkdir -p /backups && chown bun:bun /backups && chmod 700 /backups
USER bun
EXPOSE 3000
CMD ["bun", "--no-install", "dist/server.js"]
