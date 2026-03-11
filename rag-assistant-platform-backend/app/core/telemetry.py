"""OpenTelemetry tracing setup (optional).

Tracing is disabled by default.  Set the ``OTEL_EXPORTER_OTLP_ENDPOINT``
environment variable to enable it (e.g. ``http://jaeger:4318`` for a local
Jaeger all-in-one container, or an OpenTelemetry Collector).

When the endpoint is not configured, this module does nothing and the
application behaves exactly as before.

Usage in a route or service::

    from app.core.telemetry import get_tracer

    tracer = get_tracer(__name__)
    with tracer.start_as_current_span("my-operation") as span:
        span.set_attribute("key", "value")
        ...
"""
import logging

from opentelemetry import trace
from opentelemetry.sdk.resources import Resource, SERVICE_NAME, SERVICE_VERSION
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter

from app.core.config import settings

logger = logging.getLogger(__name__)

_provider: TracerProvider | None = None


def init_tracing(app=None) -> None:
    """Configure OTEL tracing.  Call once at application startup.

    When ``OTEL_EXPORTER_OTLP_ENDPOINT`` is set an OTLP/HTTP exporter is used.
    When ``DEBUG`` is true and no endpoint is configured, traces are printed to
    stdout via the ConsoleSpanExporter.
    """
    global _provider

    resource = Resource.create(
        {
            SERVICE_NAME: settings.APP_NAME,
            SERVICE_VERSION: settings.APP_VERSION,
        }
    )
    provider = TracerProvider(resource=resource)

    if settings.OTEL_EXPORTER_OTLP_ENDPOINT:
        try:
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import (
                OTLPSpanExporter,
            )
            from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
            from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor

            exporter = OTLPSpanExporter(endpoint=settings.OTEL_EXPORTER_OTLP_ENDPOINT)
            provider.add_span_processor(BatchSpanProcessor(exporter))
            _provider = provider
            trace.set_tracer_provider(provider)

            # Auto-instrument FastAPI (captures every request as a span)
            if app is not None:
                FastAPIInstrumentor.instrument_app(app)

            # Auto-instrument SQLAlchemy (captures every query)
            SQLAlchemyInstrumentor().instrument()

            logger.info(
                "OpenTelemetry tracing enabled → %s",
                settings.OTEL_EXPORTER_OTLP_ENDPOINT,
            )
        except ImportError:
            logger.warning(
                "OTEL_EXPORTER_OTLP_ENDPOINT is set but opentelemetry packages "
                "are not installed.  Install opentelemetry-exporter-otlp-proto-http "
                "and opentelemetry-instrumentation-fastapi."
            )
    elif settings.DEBUG:
        # Print spans to stdout during development
        provider.add_span_processor(BatchSpanProcessor(ConsoleSpanExporter()))
        _provider = provider
        trace.set_tracer_provider(provider)
        logger.debug("OpenTelemetry tracing → ConsoleSpanExporter (DEBUG mode)")


def get_tracer(name: str) -> trace.Tracer:
    """Return a named tracer.  Safe to call even when tracing is disabled."""
    return trace.get_tracer(name)
