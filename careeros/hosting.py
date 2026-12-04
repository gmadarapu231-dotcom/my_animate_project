"""What changes when one server hosts many people instead of one laptop.

Set `CAREEROS_HOSTED=1` on a shared server. Three things that are fine for a
single user on their own machine are wrong there, and this flag turns them off:

* **Server-wide mailbox.** The Gmail token and `CAREEROS_LOCAL_MAILBOX` belong
  to whoever runs the server. On a shared server, syncing "the" mailbox for any
  account would read the operator's mail into a stranger's pipeline.
* **Loading a profile from a server path.** `POST /api/profile/load` reads a
  file on the server's disk -- a laptop convenience, and on a shared server a
  way to read files nobody meant to expose.
* **Open mode.** A hosted server always requires sign-in.
"""

from __future__ import annotations

import os

from fastapi import HTTPException


def hosted() -> bool:
    return os.getenv("CAREEROS_HOSTED", "").strip().lower() in {"1", "true", "yes", "on"}


def refuse_when_hosted(what: str) -> None:
    if hosted():
        raise HTTPException(
            status_code=403,
            detail=f"{what} is not available on the hosted server.",
        )


def normalise_database_url(url: str) -> str:
    """Hosting providers hand out `postgres://`; SQLAlchemy wants a driver."""
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url
