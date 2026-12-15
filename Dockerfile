# Versione di prova online: un solo servizio con server (FastAPI) e app web insieme.
# Usato da Render (render.yaml). Solo dati inventati: vedi docs/prova-online.md

# 1) App web
FROM node:22-slim AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# Indirizzo del server vuoto = stesso indirizzo dell'app; striscia "Versione di prova" sempre visibile
ENV EXPO_PUBLIC_BACKEND_URL="" EXPO_PUBLIC_DEMO=true EXPO_NO_TELEMETRY=1
RUN npx expo export --platform web --output-dir /app/web

# 2) Server
FROM python:3.13-slim
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=web /app/web /app/web
ENV WEB_DIR=/app/web DEMO_MODE=true PYTHONUNBUFFERED=1
RUN useradd --create-home app
USER app
CMD ["sh", "-c", "uvicorn server:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
