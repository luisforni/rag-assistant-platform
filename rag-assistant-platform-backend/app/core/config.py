from pydantic_settings import BaseSettings
from functools import lru_cache


class Settings(BaseSettings):
    # App
    APP_NAME: str = "RAG Assistant Platform"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = False

    # Security
    SECRET_KEY: str = "change-me-in-production-use-a-long-random-string"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://user:password@postgres:5432/ragdb"

    # Redis / Celery
    REDIS_URL: str = "redis://redis:6379/0"
    CELERY_BROKER_URL: str = "redis://redis:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://redis:6379/1"

    # Vector Store (Chroma)
    CHROMA_HOST: str = "chromadb"
    CHROMA_PORT: int = 8000
    CHROMA_COLLECTION: str = "documents"

    # Embeddings (HuggingFace)
    EMBEDDING_MODEL: str = "sentence-transformers/all-MiniLM-L6-v2"

    # Reranking (cross-encoder)
    RERANK_ENABLED: bool = True
    RERANK_MODEL: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    # How many candidates to fetch from the vector store before reranking.
    # fetch_k = MAX_CONTEXT_CHUNKS * RERANK_FETCH_K_FACTOR
    RERANK_FETCH_K_FACTOR: int = 4

    # Chunking strategy: "semantic" (paragraph/sentence-aware) or "character" (legacy)
    CHUNK_STRATEGY: str = "semantic"
    # semantic strategy: max characters per merged chunk
    CHUNK_MAX_CHARS: int = 1000
    # semantic strategy: number of sentences to carry over as overlap between chunks
    CHUNK_OVERLAP_SENTENCES: int = 1
    # character strategy (legacy fallback): window size and overlap in chars
    CHUNK_SIZE: int = 512
    CHUNK_OVERLAP: int = 64

    # LLM (Ollama via OpenAI-compatible API)
    OLLAMA_BASE_URL: str = "http://ollama:11434/v1"
    LLM_MODEL: str = "llama3.2"
    LLM_TEMPERATURE: float = 0.2
    MAX_CONTEXT_CHUNKS: int = 5

    # File upload
    MAX_UPLOAD_SIZE_MB: int = 50
    ALLOWED_EXTENSIONS: list[str] = ["pdf", "txt", "docx", "md"]

    # CORS
    CORS_ORIGINS: list[str] = ["http://localhost:3002", "http://localhost:5173"]

    # Rate limiting
    RATE_LIMIT_CHAT: str = "30/minute"
    RATE_LIMIT_AUTH: str = "10/minute"

    # Observability
    # Set to an OTLP/HTTP endpoint to enable distributed tracing, e.g.:
    #   http://jaeger:4318  or  http://otel-collector:4318
    # Leave empty to disable tracing (default).
    OTEL_EXPORTER_OTLP_ENDPOINT: str = ""
    # Set to false to disable the /metrics Prometheus scrape endpoint.
    METRICS_ENABLED: bool = True

    class Config:
        env_file = ".env"
        case_sensitive = True


@lru_cache()
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
