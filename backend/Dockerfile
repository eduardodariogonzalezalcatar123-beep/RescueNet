# Imagen del backend. Se construye con la RAÍZ del repositorio como contexto,
# porque el backend importa shared/contracts/ (docs/09 §A.3) y sirve la TV web (ADR-009):
#   docker compose -f infrastructure/docker/compose.yaml build

# --- Etapa 1: compila la TV web (React + Vite) que el backend sirve en /tv (H6-A).
FROM node:26-slim AS tv-web

WORKDIR /build
COPY package.json package-lock.json ./
COPY apps/smart-tv/web/package.json apps/smart-tv/web/
RUN npm ci --workspace @rescuenet/tv-web --include-workspace-root=false

COPY shared/contracts shared/contracts
COPY apps/smart-tv/web apps/smart-tv/web
RUN npm run build --workspace @rescuenet/tv-web

# --- Etapa 2: el backend. Solo lleva la compilación de la TV, no sus herramientas.
FROM node:26-slim

WORKDIR /app
ENV NODE_ENV=production

# 1) Dependencias primero, para aprovechar la caché de capas de Docker.
COPY package.json package-lock.json ./
COPY backend/package.json backend/
RUN npm ci --omit=dev --workspace backend --include-workspace-root=false \
 && npm cache clean --force

# 2) Código fuente. Node ejecuta los .ts directamente (ADR-005): no hay compilación.
COPY backend/src backend/src
COPY backend/migrations backend/migrations
COPY shared/contracts shared/contracts

# 3) TV web compilada, en la ruta que el backend usa por omisión (RESCUENET_TV_DIR).
COPY --from=tv-web /build/apps/smart-tv/web/dist apps/smart-tv/web/dist

USER node
EXPOSE 3000
CMD ["node", "backend/src/main.ts"]
