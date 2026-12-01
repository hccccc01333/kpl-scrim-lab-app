"""战队详情 03 阵容与风格：浏览器验收并截图。

用法：
    python scripts/verify_comp_style.py
    python scripts/verify_comp_style.py --out .screenshots/comp-style --team team-6f8df5bf4a0b

只读本地已启动的工作台（默认 http://127.0.0.1:8766），不改数据。
"""
import argparse
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='http://127.0.0.1:8766')
    ap.add_argument('--out', default='.screenshots/comp-style')
    ap.add_argument('--team', default='team-6f8df5bf4a0b')
    ap.add_argument('--width', type=int, default=1440)
    ap.add_argument('--height', type=int, default=900)
    args = ap.parse_args()

    out = (ROOT / args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={'width': args.width, 'height': args.height})
        page.add_init_script(
            "try{localStorage.setItem('training-tour-complete-v3','1');}catch(e){}")
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.goto(f'{args.base}/#team/{args.team}', wait_until='domcontentloaded')
        page.wait_for_selector('[data-tp-tab="tp-comp"]', timeout=30000)
        page.click('[data-tp-tab="tp-comp"]')
        page.wait_for_selector('#tp-comp:not([hidden]) .tcs-verdict', timeout=30000)
        page.wait_for_timeout(700)

        checks = {
            'tcs-verdict': '#tp-comp .tcs-verdict',
            'tcs-kpis': '#tp-comp .tcs-kpis .tcs-kpi',
            'tcs-insights': '#tp-comp .tcs-insight',
            'tcs-ribbon': '#tp-comp .tcs-ribbon-col',
            'tcs-templates': '#tp-comp .tcs-tpl',
            'tcs-radar': '#tp-comp .tcs-radar-wrap svg',
            'tcs-quadrant': '#tp-comp .tcs-quad-wrap svg',
            'tcs-matrix': '#tp-comp .tcs-matrix-cell',
            'tcs-structure': '#tp-comp .tcs-structure .tp-card',
        }
        failed = []
        for name, selector in checks.items():
            count = page.locator(selector).count()
            print(f'{name:18} {count}')
            if not count:
                failed.append(name)

        screenshot = out / 'comp-style.png'
        page.screenshot(path=str(screenshot), full_page=True)
        print(f'截图 -> {screenshot}')

        # 下钻抽屉回归：点开边野矩阵第一个有数据的格子。
        cell = page.locator('#tp-comp .tcs-matrix-cell.is-drill').first
        if cell.count():
            cell.click()
            page.wait_for_selector('.tp-drawer:not([hidden])', timeout=5000)
            print('下钻抽屉 OK')
            page.locator('[data-tp-drawer-close]').first.click()

        # 页签切换 + 时间筛选回归：03 → 01 → 03，再把窗口缩到近 7 天。
        page.click('[data-tp-tab="tp-overview"]')
        page.wait_for_selector('#tp-overview:not([hidden])', timeout=5000)
        page.click('[data-tp-tab="tp-comp"]')
        page.wait_for_selector('#tp-comp:not([hidden]) .tcs-verdict', timeout=5000)
        page.select_option('[data-tp-select="days"]', '7')
        page.wait_for_selector('#tp-comp:not([hidden]) .tcs-verdict', timeout=5000)
        page.wait_for_timeout(300)
        print('页签切换 + 时间筛选 OK')
        page.screenshot(path=str(out / 'comp-style-7d.png'), full_page=True)

        browser.close()

    if errors:
        print('页面脚本错误：')
        for error in errors:
            print(' -', error)
    if failed or errors:
        print('验收失败：', ', '.join(failed) or '脚本错误')
        sys.exit(1)
    print('验收通过')


if __name__ == '__main__':
    main()
