"""Single source of truth for the application version.

The version is exposed through `/api/health` and rendered in the page
footer. Bump `VERSION` when releasing; `RELEASE_NOTES` feeds CHANGELOG.md.
"""
from __future__ import annotations

VERSION = '3.5.8'
RELEASE_DATE = '2026-12-01'
RELEASE_NAME = '3.5.8：对手归属读写对齐与启动自愈'
