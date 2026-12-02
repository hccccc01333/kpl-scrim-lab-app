"""Single source of truth for the application version.

The version is exposed through `/api/health` and rendered in the page
footer. Bump `VERSION` when releasing; `RELEASE_NOTES` feeds CHANGELOG.md.
"""
from __future__ import annotations

VERSION = '3.5.9'
RELEASE_DATE = '2026-12-02'
RELEASE_NAME = '3.5.9：职业按分路统计、删局自动解散编组'
