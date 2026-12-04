# One image for the hosted server: the API, the web build of the app, and the
# autopilot cron job (same image, different command).
#
#   docker build -t careeros .
#   docker run -p 8000:8000 -e CAREEROS_HOSTED=1 -e DATABASE_URL=... careeros

# -- 1. the web build of the app ---------------------------------------------
FROM node:22-slim AS web
WORKDIR /src/clients/app
COPY clients/app/package.json clients/app/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY clients/app/ ./
# No EXPO_PUBLIC_CAREEROS_API_URL here: the web build talks to whatever
# origin served it, which is this same server.
RUN npm run export:web

# -- 2. the server -----------------------------------------------------------
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CAREEROS_HOSTED=1 \
    PORT=8000
WORKDIR /app
COPY pyproject.toml README.md ./
COPY careeros/ careeros/
COPY data/ data/
# Editable install keeps the package next to clients/app/dist, which is where
# the API looks for the web build.
RUN pip install --no-cache-dir -e ".[ai,resume,postgres]"
COPY --from=web /src/clients/app/dist clients/app/dist

RUN useradd --create-home careeros && chown -R careeros /app
USER careeros
EXPOSE 8000
CMD ["sh", "-c", "careeros serve --host 0.0.0.0 --port ${PORT}"]
