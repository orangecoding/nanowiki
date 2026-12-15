# All dependencies live in the root package.json. --ignore-scripts skips the husky
# prepare hook; nothing else needs install scripts (better-sqlite3 ships prebuilt
# N-API binaries for linux x64/arm64).

# Stage 1: Build frontend
FROM node:22-slim AS frontend-build
WORKDIR /build
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile --ignore-scripts
COPY frontend/ ./frontend/
RUN yarn build

# Stage 2: Production dependencies (backend only, frontend libraries are bundled in stage 1)
FROM node:22-slim AS backend-deps
WORKDIR /build
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile --production --ignore-scripts

# Stage 3: Final image
FROM node:22-slim
WORKDIR /app

# package.json is read at runtime for the version number
COPY package.json ./
COPY --from=backend-deps /build/node_modules ./node_modules
COPY backend/ ./backend/

# Copy built frontend
COPY --from=frontend-build /build/frontend/dist ./frontend/dist

# Data directory (override via volume or NANOWIKI_DATA_DIR env var)
RUN mkdir -p /data

ENV NANOWIKI_DATA_DIR=/data
ENV PORT=3000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://localhost:'+process.env.PORT+'/api/version',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "backend/src/server.js"]
