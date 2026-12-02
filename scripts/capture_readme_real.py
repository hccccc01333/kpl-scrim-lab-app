#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""用**真实本地数据**重拍 README 截图，并在截图前把真实队名/选手昵称脱敏。

    python scripts/capture_readme_real.py --base http://127.0.0.1:8790 \
        --out docs/images --mask .tmp_shots/mask.json

脱敏只改页面上显示的文字（DOM 文本节点），不碰数据本身；数据、比分、经济曲线保持真实。
映射表由 scripts/build_mask_map.py 生成。
"""
from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

TOUR_FLAG = "localStorage.setItem('training-tour-complete-v3','1')"
DEFAULT_VIEWPORT = {'width': 1440, 'height': 900}
HERO_VIEWPORT = {'width': 1500, 'height': 938}

SHOTS = [
    {'name': '02-capture', 'route': '#ingest', 'wait': 7000},
    {'name': '03-matches', 'route': '#matches', 'wait': 4500},
    {'name': '04-players', 'route': '#players', 'wait': 7000},
    {'name': '05-team', 'route': '#teams', 'wait': 4500},
    {'name': '06-heroes', 'route': '#heroes', 'wait': 7000},
    {'name': '07-topics', 'route': '#bp', 'wait': 4000},
    {'name': '08-depth', 'route': '#featured', 'wait': 4500, 'height': 1200},
    {'name': '09-match', 'route': '#match/{match}', 'wait': 5500},
    {'name': '11-cross', 'route': '#cross', 'wait': 75000},
]

MASK_JS = """
(names) => {
  const entries = Object.entries(names).sort((a, b) => b[0].length - a[0].length);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const todo = [];
  let node;
  while ((node = walker.nextNode())) {
    const text = node.nodeValue;
    if (!text || !text.trim()) continue;
    let out = text;
    for (const [from, to] of entries) {
      if (out.includes(from)) out = out.split(from).join(to);
    }
    if (out !== text) todo.push([node, out]);
  }
  for (const [n, v] of todo) n.nodeValue = v;
  return todo.length;
}
"""


def pick_match(base: str) -> str:
    with urllib.request.urlopen(f'{base}/api/matches?limit=300', timeout=30) as response:
        payload = json.load(response)
    rows = payload.get('matches', payload) if isinstance(payload, dict) else payload
    for row in rows:
        if row.get('hasTimeline') and row.get('complete'):
            return str(row['key'])
    if rows:
        return str(rows[0]['key'])
    raise SystemExit('实例里没有对局')


def dismiss_dialog(page) -> None:
    try:
        if page.evaluate("document.querySelector('dialog[open]') !== null"):
            page.keyboard.press('Escape')
            page.wait_for_timeout(300)
            if page.evaluate("document.querySelector('dialog[open]') !== null"):
                page.click("dialog[open] [data-action='close']", timeout=2000)
            page.wait_for_timeout(300)
    except Exception:
        pass


def mask(page, names: dict) -> None:
    if not names:
        return
    for _ in range(3):
        changed = page.evaluate(MASK_JS, names)
        if not changed:
            break
        page.wait_for_timeout(250)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', default='http://127.0.0.1:8766')
    parser.add_argument('--out', default='docs/images')
    parser.add_argument('--mask', default='.tmp_shots/mask.json')
    parser.add_argument('--scale', type=float, default=2)
    parser.add_argument('--match', default='')
    parser.add_argument('--only', default='')
    args = parser.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    base = args.base.rstrip('/')
    names = {}
    mask_path = Path(args.mask)
    if mask_path.is_file():
        names = json.loads(mask_path.read_text(encoding='utf-8'))
        print(f'mask: {len(names)} 条')
    else:
        print('注意：没有 mask.json，截图里会出现真实队名与昵称')

    only = {n.strip() for n in args.only.split(',') if n.strip()}
    match_key = args.match or pick_match(base)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        if not only or 'hero' in only:
            ctx = browser.new_context(viewport=HERO_VIEWPORT, device_scale_factor=args.scale)
            ctx.add_init_script(TOUR_FLAG)
            page = ctx.new_page()
            raw = out / '.hero-raw.png'
            page.goto(f'{base}/#matches', wait_until='load')
            page.wait_for_timeout(5500)
            dismiss_dialog(page)
            mask(page, names)
            page.screenshot(path=str(raw))
            ctx.close()
            from build_readme_diagrams import frame_image
            frame_image(raw, out / 'readme-hero.png', HERO_VIEWPORT['width'])
            raw.unlink(missing_ok=True)
            print('hero readme-hero.png')

        ctx = browser.new_context(viewport=DEFAULT_VIEWPORT, device_scale_factor=args.scale)
        ctx.add_init_script(TOUR_FLAG)
        page = ctx.new_page()
        for shot in SHOTS:
            if only and shot['name'] not in only:
                continue
            page.set_viewport_size({'width': DEFAULT_VIEWPORT['width'],
                                    'height': shot.get('height', DEFAULT_VIEWPORT['height'])})
            page.goto(f'{base}/{shot["route"].format(match=match_key)}', wait_until='load')
            page.wait_for_timeout(shot['wait'])
            dismiss_dialog(page)
            mask(page, names)
            page.screenshot(path=str(out / f"{shot['name']}.png"))
            print('shot', f"{shot['name']}.png")
        ctx.close()
        browser.close()


if __name__ == '__main__':
    main()
