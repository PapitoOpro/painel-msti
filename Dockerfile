FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY server server
COPY web web
RUN npm run build -w server && npm run build -w web

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev -w server
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist
# Headless browser the panel uses to read the Bom Controle board (no API available).
RUN apk add --no-cache chromium
ENV CHROME_PATH=/usr/bin/chromium BROWSER_NO_SANDBOX=1
USER node
WORKDIR /app/server
EXPOSE 8080
CMD ["node", "dist/main.js"]
