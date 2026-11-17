# Agente de Compras UPARSISTEM: imagen para Railway (o cualquier Docker).
# Etapa 1: compila la interfaz React.
FROM node:22-slim AS interfaz
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Etapa 2: servidor FastAPI + Chromium de Playwright (para las tiendas que arman el precio con JS).
FROM python:3.10-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    TZ=America/Bogota
WORKDIR /app
COPY requirements.txt ./
# Desde Playwright 1.65 su driver (node) necesita libatomic1; la imagen slim no la trae.
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 \
 && pip install --no-cache-dir -r requirements.txt \
 && python -m playwright install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/*
COPY . .
COPY --from=interfaz /app/frontend/dist ./frontend/dist
RUN chmod +x despliegue/arrancar.sh
CMD ["sh", "despliegue/arrancar.sh"]
