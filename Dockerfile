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
# Install the npm tarball with production dependencies only; the bind mount keeps it out of every layer.
RUN --mount=type=bind,from=build,source=/out,target=/out \
    npm install --prefix /app --omit=dev --ignore-scripts --no-audit --no-fund /out/*.tgz \
 && rm -rf /root/.npm
USER node
ENTRYPOINT ["node", "/app/node_modules/@bateikoed/monobank-mcp/dist/index.js"]
