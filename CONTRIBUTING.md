# Contributing to RAG Assistant Platform

Thank you for your interest in contributing! Please follow these guidelines to keep the codebase consistent and the review process smooth.

---

## Table of Contents

1. [Development setup](#development-setup)
2. [Branch strategy](#branch-strategy)
3. [Commit conventions](#commit-conventions)
4. [Backend guidelines](#backend-guidelines)
5. [Frontend guidelines](#frontend-guidelines)
6. [Tests](#tests)
7. [Pull request process](#pull-request-process)

---

## Development setup

```bash
# 1. Clone
git clone https://github.com/YOUR_ORG/rag-assistant-platform.git
cd rag-assistant-platform

# 2. Copy env files
cp .env.example .env
cp frontend/.env.example frontend/.env.local

# 3. Install all dependencies
make install

# 4. Start infrastructure + services
make up

# 5. (Optional) Run in watch mode
make dev-backend   # uvicorn --reload
make dev-frontend  # vite dev
```

---

## Branch strategy

| Branch | Purpose |
|--------|---------|
| `main` | Production-ready code; protected |
| `develop` | Integration branch; PRs merge here |
| `feat/<name>` | New features |
| `fix/<name>` | Bug fixes |
| `chore/<name>` | Maintenance (deps, CI, docs) |

---

## Commit conventions

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add document delete endpoint
fix: handle empty history in RAG service
chore: bump openai dependency to 1.35
docs: update README quick-start section
test: add refresh token exchange tests
```

Breaking changes must include `!` after the type and a `BREAKING CHANGE:` footer.

---

## Backend guidelines

- **Python 3.12**, **FastAPI 0.111+**, **Pydantic v2**
- All new settings go in `app/core/config.py` as typed `Settings` fields
- New routes live in `app/api/routes/` and are registered in `main.py`
- Rate-limit sensitive endpoints by importing `limiter` from `app/core/limiter.py`
- Run linting before pushing:
  ```bash
  make lint-backend   # ruff check + ruff format --check
  make format         # auto-fix formatting
  ```
- Run type checking: `mypy app`

### Database changes

1. Modify the SQLAlchemy model in `app/models/`
2. Generate a migration: `make migrate-create name=describe_change`
3. Review the generated file in `alembic/versions/`
4. Apply: `make migrate`

---

## Frontend guidelines

- **React 18**, **Vite**, **Tailwind CSS**
- Components live in `src/components/<Feature>/`
- Custom hooks live in `src/hooks/`
- All API calls go through `src/services/api.js` (axios instance with auth interceptor)
- Never store sensitive data beyond JWTs in `localStorage`

---

## Tests

```bash
# Backend (pytest + asyncio)
make test-backend

# Frontend (vitest)
make test-frontend

# All
make test
```

- Backend tests use an in-memory SQLite DB (no Postgres needed locally)
- Mock all external services (OpenAI, ChromaDB, Celery) in tests
- Aim for ≥ 80% coverage on new code (`pytest --cov`)

---

## Pull request process

1. Fork → branch from `develop`
2. Write or update tests for your change
3. Ensure `make lint` and `make test` pass locally
4. Open a PR against `develop` with a clear description
5. At least one reviewer approval required
6. Squash-merge is preferred

Please update `CHANGELOG.md` under `[Unreleased]` for user-visible changes.
