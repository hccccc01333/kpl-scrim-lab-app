"""Single source of truth for the application version.

The version is exposed through `/api/health` and rendered in the page
footer. Bump `VERSION` when releasing; `RELEASE_NOTES` feeds CHANGELOG.md.
"""
from __future__ import annotations

VERSION = '3.5.14'
RELEASE_DATE = '2026-12-03'
RELEASE_NAME = '3.5.14：单局占比出数、返回回到来路'
