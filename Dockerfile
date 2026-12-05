# Build on the host architecture: the output is pure JavaScript.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
# The allowlist .dockerignore limits this copy to the build inputs.
COPY . .
RUN npm run build \
 && mkdir /out \
 && npm pack --pack-destination /out

FROM node:22-alpine
LABEL io.modelcontextprotocol.server.name="io.github.bateikoEd/monobank-mcp" \
      org.opencontainers.image.source="https://github.com/bateikoEd/monobank-mcp" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.description="Read-only MCP server for the Monobank Personal API (stdio)"
ENV NODE_ENV=production
WORKDIR /app
# Runtime dependencies come from the lockfile the tests and the Inspector ran against, never from a
# fresh registry resolution. package.json is the one the tarball carries, so both agree by construction.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && rm -rf /root/.npm
# Unpack the packed npm tarball next to them; the bind mount keeps it out of every layer.
RUN --mount=type=bind,from=build,source=/out,target=/out \
    mkdir -p node_modules/@bateikoed/monobank-mcp \
 && tar -xzf /out/*.tgz -C node_modules/@bateikoed/monobank-mcp --strip-components=1
USER node
ENTRYPOINT ["node", "/app/node_modules/@bateikoed/monobank-mcp/dist/index.js"]
