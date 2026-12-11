# The Accords: one image with the app server and the built web app.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/api/package.json packages/api/
COPY packages/engine/package.json packages/engine/
COPY packages/maps/package.json packages/maps/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build -w @accords/web
RUN ln -s /app/apps/server/bin/accords /usr/local/bin/accords

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY packages/api/package.json packages/api/
COPY packages/engine/package.json packages/engine/
COPY packages/maps/package.json packages/maps/
RUN npm ci --omit=dev --no-audit --no-fund -w @accords/server
# The server runs the engine and Maps as TypeScript (Node strips the types), so copy them as source.
COPY apps/server apps/server
COPY packages/api/src packages/api/src
COPY packages/engine/src packages/engine/src
COPY packages/maps/src packages/maps/src
COPY packages/maps/data packages/maps/data
COPY --from=build /app/apps/web/dist apps/web/dist
# The Operator's command: `docker compose exec app accords reset-password <username>`.
RUN ln -s /app/apps/server/bin/accords /usr/local/bin/accords
USER node
EXPOSE 8080
CMD ["node", "apps/server/src/main.ts"]
