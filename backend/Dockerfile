# Imagen del backend. Se construye con la RAÍZ del repositorio como contexto,
# porque el backend importará shared/contracts/ (docs/09 §A.3):
#   docker compose -f infrastructure/docker/compose.yaml build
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

USER node
EXPOSE 3000
CMD ["node", "backend/src/main.ts"]
