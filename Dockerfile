# The official Playwright image ships Chromium and its system libraries.
FROM mcr.microsoft.com/playwright:v1.63.0-noble AS build
# The image's Node may be newer than native modules' prebuilt binaries (better-sqlite3),
# so the build stage can compile them. The runtime stage stays free of build tools.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/
RUN npm ci --no-audit --no-fund
COPY . .
# Workspace-level node_modules hold versions that differ from the hoisted ones; make sure
# the directories exist so the runtime stage can copy them unconditionally.
RUN npm run build && npm prune --omit=dev && mkdir -p apps/server/node_modules

FROM mcr.microsoft.com/playwright:v1.63.0-noble
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/app/data PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/apps/server/package.json ./apps/server/
COPY --from=build /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/server/assets ./apps/server/assets
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/packages/shared ./packages/shared
COPY samples ./samples
EXPOSE 3000
VOLUME ["/app/data"]
CMD ["node", "apps/server/dist/index.js"]
