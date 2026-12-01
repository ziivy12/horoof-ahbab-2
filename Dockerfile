FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Set on Render so the built pages call this server by its full address, also when they are served by Wix.
ARG PUBLIC_API_ORIGIN
ENV PUBLIC_API_ORIGIN=$PUBLIC_API_ORIGIN
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/data ./data
COPY --from=build /app/package.json ./package.json
USER node
EXPOSE 3000
CMD ["node", "dist-server/index.mjs"]
