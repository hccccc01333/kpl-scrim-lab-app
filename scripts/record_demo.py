#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""录一段真实操作演示（无鼠标、无旁白），输出 webm，再由 ffmpeg 转 gif/mp4。

    python scripts/record_demo.py --base http://127.0.0.1:8790 --out .tmp_shots/demo.webm
"""
from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

TOUR_FLAG = "localStorage.setItem('training-tour-complete-v3','1')"


def pick_match(base: str) -> str:
    with urllib.request.urlopen(f'{base}/api/matches?limit=300', timeout=30) as r:
        payload = json.load(r)
    rows = payload.get('matches', payload) if isinstance(payload, dict) else payload
    for row in rows:
        if row.get('hasTimeline') and row.get('complete'):
            return str(row['key'])
    return str(rows[0]['key'])


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', default='http://127.0.0.1:8766')
    parser.add_argument('--out', default='.tmp_shots/demo.webm')
    parser.add_argument('--mask', default='.tmp_shots/mask.json')
    args = parser.parse_args()

    base = args.base.rstrip('/')
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    names = {}
    if Path(args.mask).is_file():
        names = json.loads(Path(args.mask).read_text(encoding='utf-8'))
    match_key = pick_match(base)

    mask_js = """
    (names) => {
      const entries = Object.entries(names).sort((a, b) => b[0].length - a[0].length);
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const todo = []; let node;
      while ((node = walker.nextNode())) {
        const t = node.nodeValue; if (!t || !t.trim()) continue;
        let o = t;
        for (const [f, v] of entries) if (o.includes(f)) o = o.split(f).join(v);
        if (o !== t) todo.push([node, o]);
      }
      for (const [n, v] of todo) n.nodeValue = v;
      return todo.length;
    }
    """

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(
            viewport={'width': 1280, 'height': 800},
            record_video_dir=str(out.parent),
            record_video_size={'width': 1280, 'height': 800},
        )
        ctx.add_init_script(TOUR_FLAG)
        page = ctx.new_page()

        def step(route: str, wait: int, mask: bool = True) -> None:
            page.goto(f'{base}/{route}', wait_until='load')
            page.wait_for_timeout(wait)
            try:
                if page.evaluate("document.querySelector('dialog[open]') !== null"):
                    page.keyboard.press('Escape')
            except Exception:
                pass
            if mask and names:
                for _ in range(3):
                    if not page.evaluate(mask_js, names):
                        break
                    page.wait_for_timeout(200)

        step('#overview', 5000)
        step('#matches', 4000)
        step(f'#match/{match_key}', 5000)
        if page.locator("text=十人数据").count():
            page.click("text=十人数据")
            page.wait_for_timeout(4500)
        step('#bp', 4500)
        page.wait_for_timeout(1200)

        video = page.video
        ctx.close()
        saved = video.path()
        browser.close()

    Path(saved).replace(out)
    print('video', out, out.stat().st_size)


if __name__ == '__main__':
    main()
