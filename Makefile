# ============================================================
# RAG Assistant Platform — Monorepo Makefile
# ============================================================
.PHONY: help install dev test lint format build up down logs migrate

BACKEND_DIR  := rag-assistant-platform-backend
FRONTEND_DIR := rag-assistant-platform-frontend
BOT_DIR      := rag-assistant-platform-teams-bot

# ─── Help ────────────────────────────────────────────────────
help:
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-22s\033[0m %s\n", $$1, $$2}'

# ─── Install ─────────────────────────────────────────────────
install: install-backend install-frontend install-bot ## Install all dependencies

install-backend: ## Install Python dependencies
	cd $(BACKEND_DIR) && pip install -e ".[dev]"

install-frontend: ## Install Node dependencies (frontend)
	cd $(FRONTEND_DIR) && npm ci

install-bot: ## Install Node dependencies (teams-bot)
	cd $(BOT_DIR) && npm ci

# ─── Lint / Format ───────────────────────────────────────────
lint: lint-backend lint-frontend ## Lint all modules

lint-backend: ## Ruff + mypy
	cd $(BACKEND_DIR) && ruff check app tests && mypy app

lint-frontend: ## ESLint
	cd $(FRONTEND_DIR) && npm run lint

format: ## Auto-format Python code
	cd $(BACKEND_DIR) && ruff format app tests && ruff check --fix app tests

# ─── Test ────────────────────────────────────────────────────
test: test-backend ## Run all test suites

test-backend: ## Pytest with coverage
	cd $(BACKEND_DIR) && pytest tests/ -v --cov=app --cov-report=term-missing

test-frontend: ## Vitest
	cd $(FRONTEND_DIR) && npm test

# ─── Database migrations ─────────────────────────────────────
migrate: ## Apply Alembic migrations (requires running DB)
	cd $(BACKEND_DIR) && alembic upgrade head

migrate-create: ## Create a new Alembic migration (MSG="description")
	cd $(BACKEND_DIR) && alembic revision --autogenerate -m "$(MSG)"

migrate-rollback: ## Rollback last Alembic migration
	cd $(BACKEND_DIR) && alembic downgrade -1

# ─── Docker Compose ──────────────────────────────────────────
up: ## Start all services (detached)
	docker compose -f docker-compose.yml up -d --build

down: ## Stop all services
	docker compose -f docker-compose.yml down

down-volumes: ## Stop and remove all volumes
	docker compose -f docker-compose.yml down -v

logs: ## Tail logs from all services
	docker compose -f docker-compose.yml logs -f

logs-backend: ## Tail backend logs only
	docker compose -f docker-compose.yml logs -f backend

restart-backend: ## Rebuild and restart the backend service
	docker compose -f docker-compose.yml up -d --build backend

# ─── Build ───────────────────────────────────────────────────
build: ## Build production Docker images
	docker build -t rag-backend:latest $(BACKEND_DIR)
	docker build -t rag-frontend:latest $(FRONTEND_DIR)
	docker build -t rag-teams-bot:latest $(BOT_DIR)

# ─── Dev helpers ─────────────────────────────────────────────
dev-backend: ## Run backend locally (hot-reload)
	cd $(BACKEND_DIR) && uvicorn main:app --reload --host 0.0.0.0 --port 8000

dev-frontend: ## Run frontend locally
	cd $(FRONTEND_DIR) && npm run dev

dev-worker: ## Run Celery worker locally
	cd $(BACKEND_DIR) && celery -A app.workers.celery_app worker --loglevel=info -Q default

dev-flower: ## Run Flower monitoring UI
	cd $(BACKEND_DIR) && celery -A app.workers.celery_app flower --port=5555

env: ## Copy .env.example to .env
	cp .env.example .env
	@echo "⚠️  Edit .env and fill in secrets before running."

# ─── Subtree mirrors ─────────────────────────────────────────
# Syncs each module folder → its individual GitHub repo.
# Run after committing changes to the monorepo.

subtree-push-backend: ## Push backend changes to mirror repo
	git subtree push --prefix=$(BACKEND_DIR) backend main

subtree-push-frontend: ## Push frontend changes to mirror repo
	git subtree push --prefix=$(FRONTEND_DIR) frontend main

subtree-push-bot: ## Push teams-bot changes to mirror repo
	git subtree push --prefix=$(BOT_DIR) teams-bot main

subtree-push-all: subtree-push-backend subtree-push-frontend subtree-push-bot ## Sync all modules to their mirror repos
	@echo "✓ All module mirrors updated."
