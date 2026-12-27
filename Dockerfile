FROM node:22-bookworm-slim AS build
# better-sqlite3 is compiled during npm ci
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build

# See .env.example for the rest. Mount /data (writable) and /music.
ENV NODE_ENV=production PORT=5000 DATA_DIR=/data MUSIC_DIR=/music BODY_SIZE_LIMIT=500M
USER node
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

CMD ["node", "build"]
