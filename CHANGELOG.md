# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
This project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added
- **Rate limiting** via `slowapi` — 10 req/min on `/auth/token`, 30 req/min on `/chat/` (`RATE_LIMIT_AUTH` / `RATE_LIMIT_CHAT` env vars)
- **Refresh token** endpoint (`POST /api/v1/auth/refresh`) with JWT type validation (`"type": "refresh"`)
- **SSE streaming** chat (`stream: true` flag) with frontend `AbortController` stop button
- **Structlog** structured logging middleware with `X-Request-ID` response header
- **Health check** endpoint (`GET /health`) with per-service latency for DB, Redis, ChromaDB
- **Alembic** migrations (`alembic upgrade head`) — namespace + schema versioning
- **Multi-stage Dockerfiles** for backend and frontend (non-root users, HEALTHCHECK)
- **HPA** for backend (2–8 pods, CPU 70%) and Celery worker (1–6 pods, CPU 80%)
- **Redis-backed conversation history** for Teams bot (`historyStore.js`) — survives restarts
- **`/clear`** and **`/help`** commands in Teams bot
- **Auto-refresh** JWT interceptor in frontend axios client (deduplicates concurrent refreshes)
- **Filename sanitization** in document upload (strips path traversal, replaces unsafe chars)
- **Frontend tests** (`vitest` + `@testing-library/react`) for `Login` and `ChatWindow`
- **K8s manifests**: `namespace.yaml`, `worker-deployment.yaml`, `secrets-example.yaml`
- `CONTRIBUTING.md`, `CHANGELOG.md`, `Makefile`, `.env.example`, `frontend/.env.example`

### Fixed
- `useAuth.js` — removed double `access_token` storage; `logout()` now clears `refresh_token`
- Removed duplicate `ci-cd.yml` GitHub Actions workflow (kept separate `ci.yml` + `cd.yml`)

---

## [1.0.0] — 2026-03-10

### Added
- Initial monorepo structure: `backend/`, `frontend/`, `teams-bot/`, `k8s/`
- FastAPI backend with JWT auth, document upload/indexing, RAG pipeline
- React 18 SPA with Tailwind CSS
- Celery + Redis task queue for async document processing
- ChromaDB vector store with `all-MiniLM-L6-v2` embeddings
- OpenAI GPT-4o-mini integration
- Microsoft Teams Bot Framework v4 integration
- Docker Compose full-stack orchestration
- GitHub Actions CI/CD pipelines
