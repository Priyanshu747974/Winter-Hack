"""A small in-process sliding-window rate limiter (v0.3).

It protects the new write endpoints (and Polly costs) on a single instance. With
several instances behind a load balancer, add a shared limit at the edge
(API Gateway / WAF) or move this to Redis.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from app.core.errors import TooManyRequestsError


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, window_s: float) -> None:
        if limit <= 0:
            return
        now = time.monotonic()
        with self._lock:
            hits = self._hits[key]
            while hits and now - hits[0] >= window_s:
                hits.popleft()
            if len(hits) >= limit:
                retry = int(window_s - (now - hits[0])) + 1
                raise TooManyRequestsError(f"Too many requests. Try again in {retry} s.")
            hits.append(now)
