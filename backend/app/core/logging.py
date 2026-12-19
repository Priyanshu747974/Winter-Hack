"""Logging setup: one readable line per event, which also works well in CloudWatch."""

import logging


def setup_logging(level: str = "INFO") -> None:
    logging.basicConfig(
        level=level.upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    # httpx logs every request at INFO; keep it quieter.
    logging.getLogger("httpx").setLevel(logging.WARNING)
