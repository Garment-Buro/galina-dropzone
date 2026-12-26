FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The tile host is public and is folded into the browser bundle at build time.
ARG NEXT_PUBLIC_DROPZONE_MAP_TILES
RUN DROPZONE_STANDALONE=1 npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    DROPZONE_DB_PATH=/app/data/dropzone.sqlite

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/assets/fonts ./assets/fonts
COPY --from=build --chown=node:node /app/assets/tochka-root.pem ./assets/tochka-root.pem
RUN install -d -o node -g node -m 0750 /app/data /app/.next/cache \
    && install -o node -g node -m 0640 /dev/null /app/data/.keep

USER node
EXPOSE 3000
CMD ["node", "server.js"]
