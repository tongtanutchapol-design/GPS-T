# Build context: repository root (docker-compose.yml), so database/migrations is reachable.
FROM node:24.24.0-alpine AS build
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

FROM node:24.24.0-alpine
ENV NODE_ENV=production \
    PORT=3000 \
    MIGRATIONS_DIR=/app/database/migrations \
    UPLOAD_DIR=/app/storage/uploads
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY database/migrations ./database/migrations
RUN mkdir -p storage/uploads && chown -R node:node storage
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
