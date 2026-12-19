"""Application exceptions and their HTTP mapping.

Services raise these plain Python exceptions. `register_exception_handlers`
turns them into clean JSON error responses, so route functions stay simple.
"""

import logging

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

logger = logging.getLogger(__name__)


class NightRiderError(Exception):
    """Base class for expected application errors."""

    status_code: int = status.HTTP_400_BAD_REQUEST

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


class NotFoundError(NightRiderError):
    status_code = status.HTTP_404_NOT_FOUND


class ValidationFailedError(NightRiderError):
    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT


class ConflictError(NightRiderError):
    status_code = status.HTTP_409_CONFLICT


class ExternalServiceError(NightRiderError):
    """An upstream API (Open-Meteo, routing provider) failed or timed out."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE


# ---- access control and limits (added with the voice and safety features, v0.3) ---- #
class UnauthorizedError(NightRiderError):
    """Missing or invalid rider token."""

    status_code = status.HTTP_401_UNAUTHORIZED
    code = "unauthorized"


class ForbiddenError(NightRiderError):
    status_code = status.HTTP_403_FORBIDDEN
    code = "forbidden"


class TooManyRequestsError(NightRiderError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    code = "rate_limited"


# ---- routing / mapping errors (added with the risk-aware routing feature) ---- #
class NoRouteError(NightRiderError):
    """The routing engine found no road route between the two points."""

    status_code = status.HTTP_404_NOT_FOUND
    code = "no_route"


class OutOfCoverageError(NightRiderError):
    """A point is outside the supported service area or too far from any road."""

    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "outside_coverage"


class UpstreamTimeoutError(ExternalServiceError):
    """An upstream provider did not answer in time."""

    status_code = status.HTTP_504_GATEWAY_TIMEOUT
    code = "upstream_timeout"


class UpstreamBadResponseError(ExternalServiceError):
    """An upstream provider answered with something we could not understand."""

    status_code = status.HTTP_502_BAD_GATEWAY
    code = "upstream_malformed"


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(NightRiderError)
    async def _app_error(_: Request, exc: NightRiderError) -> JSONResponse:
        if exc.status_code >= 500:
            logger.warning("%s: %s", type(exc).__name__, exc.detail)
        content: dict[str, str] = {"detail": exc.detail}
        code = getattr(exc, "code", None)
        if code:  # routing and access errors carry a machine-readable code
            content["code"] = code
        headers = {"WWW-Authenticate": "Bearer"} if isinstance(exc, UnauthorizedError) else None
        return JSONResponse(status_code=exc.status_code, content=content, headers=headers)

    @app.exception_handler(OperationalError)
    async def _db_down(_: Request, exc: OperationalError) -> JSONResponse:
        logger.error("Database unavailable: %s", exc.orig)
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": "Database is unavailable. Is PostgreSQL running?"},
        )
