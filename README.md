# RAG Assistant Platform

An enterprise-grade **Retrieval-Augmented Generation (RAG)** platform — a monorepo showcasing full-stack engineering skills across Python/FastAPI microservices, distributed task processing with Celery, a React SPA, Microsoft Teams Bot Framework integration, Docker, Kubernetes and GitHub Actions CI/CD.

---

## Repository layout

```
rag-assistant-platform/
├── backend/                   # Python 3.12 + FastAPI microservice
│   ├── app/
│   │   ├── api/
│   │   │   ├── deps.py        # DI: DB session, auth, CurrentUser
│   │   │   └── routes/
│   │   │       ├── auth.py    # register, login, refresh, me
│   │   │       ├── chat.py    # RAG chat (JSON + SSE streaming)
│   │   │       ├── documents.py
│   │   │       └── health.py  # detailed health (DB, Redis, Chroma)
│   │   ├── core/
│   │   │   ├── config.py      # pydantic-settings, .env
│   │   │   └── security.py    # bcrypt, JWT access + refresh tokens
│   │   ├── middleware/
│   │   │   └── logging.py     # structlog request/response middleware
│   │   ├── models/            # SQLAlchemy ORM models
│   │   ├── services/
│   │   │   ├── embedding_service.py   # HuggingFace sentence-transformers
│   │   │   ├── llm_service.py         # OpenAI (stream + non-stream)
│   │   │   └── rag_service.py         # ChromaDB indexing & retrieval
│   │   └── workers/
│   │       ├── celery_app.py
│   │       └── tasks.py       # process_document, delete_document_vectors
│   ├── alembic/               # Database migrations
│   ├── tests/                 # pytest (SQLite in-memory)
│   ├── pyproject.toml
│   └── Dockerfile             # Multi-stage build
├── frontend/                  # React 18 + Vite + Tailwind CSS
│   ├── src/
│   │   ├── components/
│   │   │   ├── Auth/          # Login form
│   │   │   ├── Chat/          # ChatWindow (SSE streaming), MessageBubble
│   │   │   └── Documents/     # Drag-and-drop upload
│   │   ├── hooks/
│   │   │   ├── useAuth.js
│   │   │   └── useChat.js     # SSE streaming + stop support
│   │   └── services/
│   │       └── api.js         # axios + JWT auto-refresh interceptor
│   └── Dockerfile             # Multi-stage (Node build → nginx serve)
├── teams-bot/                 # Microsoft Teams Bot Framework (Node.js)
│   ├── src/
│   │   ├── bot.js             # ActivityHandler + /clear /help commands
│   │   ├── ragClient.js       # HTTP client → backend /chat
│   │   └── historyStore.js    # Redis-backed conversation history
│   └── index.js               # restify HTTP server
├── k8s/                       # Kubernetes manifests + HPA
├── .github/workflows/
│   ├── ci.yml                 # lint → test → docker build
│   └── cd.yml                 # push images → kubectl rollout
├── docker-compose.yml         # Full local stack (postgres, redis, chroma, …)
├── .env.example               # Environment variable reference
└── Makefile                   # Developer shortcuts
```

---

## Architecture

```
┌──────────────┐    REST + JWT     ┌────────────────────────────┐
│  React SPA   │ ◄───────────────► │  FastAPI  /api/v1          │
│  Vite +      │    SSE streaming  │  auth / documents / chat   │
│  Tailwind    │                   │  health (deep check)       │
└──────────────┘                   └───────────┬────────────────┘
                                               │  enqueue
┌──────────────────┐  REST + JWT               ▼
│  Teams Bot       │ ◄──────────  ┌────────────────────────────┐
│  Bot Framework   │              │  Celery Workers            │
│  Node.js         │              │  • PDF/DOCX text extract   │
│  Redis history   │              │  • sentence-transformers   │
└──────────────────┘              │  • ChromaDB upsert         │
                                  └───────────┬────────────────┘
              ┌───────────────────────────────┼──────────────┐
              ▼                               ▼              ▼
      ┌──────────────┐              ┌───────────────┐  ┌──────────┐
      │  PostgreSQL  │              │  ChromaDB     │  │  Redis   │
      │  users       │              │  vector store │  │  broker  │
      │  documents   │              │  (cosine sim) │  │  cache   │
      └──────────────┘              └───────────────┘  └──────────┘
```

### Key design decisions

| Concern | Solution |
|---|---|
| Auth | JWT access tokens (60 min) + refresh tokens (7 days). Token type field prevents access tokens being used on `/refresh`. |
| Async I/O | FastAPI + asyncpg for non-blocking DB access; Celery for CPU-bound embedding work. |
| RAG pipeline | Documents → pdfplumber/python-docx → overlapping chunks (512 chars, 64 overlap) → `all-MiniLM-L6-v2` embeddings → ChromaDB cosine search. |
| Streaming | `/chat/` accepts `stream: true`; backend uses OpenAI streaming API and forwards SSE to the browser. |
| Observability | `structlog` JSON logging + `X-Request-ID` headers + Celery Flower dashboard. |
| Scale | Kubernetes HPA (CPU-based) for backend (2–8 pods) and worker (1–6 pods). |

---

## Quick start

### Prerequisites
- Docker + Docker Compose v2
- `OPENAI_API_KEY` (or any OpenAI-compatible endpoint)

```bash
# 1. Clone and configure
git clone https://github.com/YOUR_ORG/rag-assistant-platform.git
cd rag-assistant-platform
make env          # copies .env.example → .env

# 2. Edit .env: set OPENAI_API_KEY and SECRET_KEY

# 3. Start the full stack
make up

# 4. Open the app
xdg-open http://localhost:3000   # React SPA
xdg-open http://localhost:8000/api/docs   # FastAPI Swagger UI
xdg-open http://localhost:5555   # Celery Flower
```

### Local development (no Docker)

```bash
# Backend
make install-backend
make dev-backend         # uvicorn hot-reload on :8000

# Frontend
make install-frontend
make dev-frontend        # Vite dev server on :5173

# Celery worker
make dev-worker
```

---

## Running tests

```bash
make test                # pytest with coverage (SQLite in-memory, no external services)
make lint                # ruff + mypy
make format              # ruff auto-fix
```

---

## Database migrations

```bash
# Apply pending migrations
make migrate

# Create a new migration (auto-detect model changes)
make migrate-create MSG="add refresh_token_table"

# Rollback one migration
make migrate-rollback
```

---

## Environment variables

See [.env.example](.env.example) for the full reference. Key variables:

| Variable | Description |
|---|---|
| `SECRET_KEY` | Random 32-byte hex string for JWT signing |
| `OPENAI_API_KEY` | OpenAI (or compatible) API key |
| `DATABASE_URL` | `postgresql+asyncpg://user:pass@host/db` |
| `REDIS_URL` | `redis://host:6379/0` |
| `EMBEDDING_MODEL` | HuggingFace model name (default: `all-MiniLM-L6-v2`) |
| `LLM_MODEL` | OpenAI model (default: `gpt-4o-mini`) |

---

## CI/CD

| Workflow | Trigger | Steps |
|---|---|---|
| `ci.yml` | PR / push to `main`/`develop` | lint → type-check → test (with Postgres + Redis services) → Docker build smoke test |
| `cd.yml` | Push to `main` or semver tag | Build & push images to GHCR → `kubectl set image` rolling update |

---

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python 3.12, FastAPI, SQLAlchemy (async), Alembic, Pydantic v2 |
| Task queue | Celery 5, Redis |
| Vector store | ChromaDB (HNSW cosine similarity) |
| Embeddings | HuggingFace `sentence-transformers` |
| LLM | OpenAI API (streaming via SSE) |
| Auth | JWT (access + refresh), bcrypt, OAuth2 password flow |
| Frontend | React 18, Vite, Tailwind CSS, axios |
| Teams Bot | botbuilder v4, restify, ioredis |
| Infra | Docker (multi-stage), Docker Compose, Kubernetes + HPA |
| CI/CD | GitHub Actions, GHCR |
| Observability | structlog, Celery Flower |
      └──────────────┘               └──────────────────┘  └──────────┘
```

---

## Tech stack

| Layer | Technology |
|---|---|
| **Backend API** | Python 3.12, FastAPI, SQLAlchemy 2 (async), Pydantic v2 |
| **Auth** | OAuth2 / JWT (python-jose + passlib bcrypt) |
| **Async tasks** | Celery 5 + Redis broker |
| **Embeddings** | `sentence-transformers` (HuggingFace, MiniLM-L6-v2) |
| **Vector store** | ChromaDB (cosine similarity, HNSW index) |
| **LLM** | OpenAI GPT-4o-mini (swappable via `LLMService`) |
| **Document parsing** | pdfplumber, python-docx |
| **Frontend** | React 18, Vite, Tailwind CSS, React Router v6 |
| **Teams Bot** | Node.js, Bot Framework SDK v4, Restify |
| **Database** | PostgreSQL 16 |
| **Containerisation** | Docker, Docker Compose |
| **Orchestration** | Kubernetes (Deployments, Services, Ingress) |
| **CI/CD** | GitHub Actions (lint → test → build → push → deploy) |

---

## Project structure

```
rag-assistant-platform/
├── backend/                    # FastAPI service
│   ├── main.py                 # App factory & lifespan
│   ├── app/
│   │   ├── api/routes/         # auth | documents | chat
│   │   ├── core/               # config (pydantic-settings) + security
│   │   ├── models/             # SQLAlchemy ORM: User, Document
│   │   ├── services/           # EmbeddingService | RAGService | LLMService
│   │   └── workers/            # Celery app + tasks
│   └── tests/                  # pytest (auth + RAG unit tests)
├── frontend/                   # React SPA
│   └── src/
│       ├── components/         # Chat | Documents | Auth
│       ├── hooks/              # useAuth | useChat
│       └── services/api.js     # Axios REST client
├── teams-bot/                  # Bot Framework (Node.js)
│   └── src/
│       ├── bot.js              # ActivityHandler
│       └── ragClient.js        # Axios proxy to backend
├── k8s/                        # Kubernetes manifests
├── .github/workflows/ci-cd.yml # Full CI/CD pipeline
└── docker-compose.yml          # Local dev environment
```

---

## Quick start (Docker Compose)

```bash
# 1. Clone the repository
git clone https://github.com/YOUR_ORG/rag-assistant-platform.git
cd rag-assistant-platform

# 2. Configure environment
cp .env.example .env
# Edit .env — set OPENAI_API_KEY and SECRET_KEY at minimum

# 3. Start all services
docker compose up --build

# 4. Open the UI
open http://localhost:3000
# FastAPI docs: http://localhost:8000/api/docs
# Celery Flower: http://localhost:5555
```

---

## Running tests

```bash
# Backend (Python)
cd backend
pip install -r requirements.txt ruff
ruff check .
pytest tests/ -v

# Frontend
cd frontend
npm ci && npm run build

# Teams Bot
cd teams-bot
npm ci && npm test
```

---

## Key design decisions

### RAG pipeline
1. **Upload** — user uploads a PDF/TXT/DOCX via REST endpoint.
2. **Celery task** — `process_document` runs asynchronously: extracts text, splits it into 512-char overlapping chunks, generates embeddings via HuggingFace `sentence-transformers`.
3. **Vector store** — embeddings are upserted into ChromaDB with cosine similarity.
4. **Chat** — on each user question, the top-5 relevant chunks are retrieved and injected into the LLM prompt as `<context>`, implementing standard RAG.

### Security
- Passwords hashed with bcrypt (passlib).
- JWT tokens signed with HS256; short expiry (60 min by default).
- Non-root Docker users in all images.
- Input validation via Pydantic v2 (strict mode on schemas).
- File type and size validation before upload.

### Scalability
- Stateless FastAPI instances → horizontal scaling.
- Celery workers scale independently for heavy document processing.
- ChromaDB configured with HNSW index for sub-millisecond retrieval.

---

## Environment variables

| Variable | Description |
|---|---|
| `SECRET_KEY` | JWT signing key (generate with `openssl rand -hex 32`) |
| `OPENAI_API_KEY` | OpenAI API key |
| `DATABASE_URL` | PostgreSQL async URL |
| `REDIS_URL` | Redis connection URL |
| `CHROMA_HOST` / `CHROMA_PORT` | ChromaDB connection |
| `EMBEDDING_MODEL` | HuggingFace model name |
| `MICROSOFT_APP_ID` | Teams Bot App Id |
| `MICROSOFT_APP_PASSWORD` | Teams Bot App Password |
| `RAG_BOT_TOKEN` | Service-account JWT for bot → backend auth |

---

## CI/CD pipeline

```
push → main
  ├── backend-ci   (ruff lint + pytest)
  ├── frontend-ci  (eslint + vite build)
  └── bot-ci       (jest)
        ↓ all pass
  docker-build     (ghcr.io images, SHA tags)
        ↓
  deploy           (kubectl apply → production k8s cluster)
```

---

## Roadmap / bonus items

- [ ] Streaming responses via Server-Sent Events
- [ ] Azure OpenAI / Google Vertex AI adapter
- [ ] OAuth2 social login (Google, Microsoft Entra)
- [ ] spaCy / Hugging Face NER for automatic metadata tagging
- [ ] Multi-tenant support with document-level permissions
- [ ] Evaluation pipeline (RAGAS metrics)
