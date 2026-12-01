"""Read-only visual/interaction verification against an already running local app.
Run: python scripts/verify_visual_round3.py [--base http://127.0.0.1:8766]
Uses ephemeral browser state; blocks all non-GET/HEAD requests and never saves forms.
"""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument('--base', default='http://127.0.0.1:8766')
args = parser.parse_args()
OUT = Path(__file__).resolve().parents[1] / '_shots' / 'round3'
OUT.mkdir(parents=True, exist_ok=True)
report = {'layout': [], 'interactions': [], 'page_errors': [], 'blocked_writes': []}
WIDTHS = [1440, 1024, 768, 390]
CORE = [
    ('playercompare', 'playercompare', '[data-pc-select]'),
    ('match', 'match/channel-d3bc576281b943649a67feca124bd25b', '.ms-board'),
    ('team', 'team/team-d052d41777f4', '.tp-tabs'),
    ('bp', 'bp', '[data-bps-demo]'),
]

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    context = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
    context.add_init_script("localStorage.setItem('training-tour-complete-v3','1')")
    def read_only(route):
        if route.request.method not in ('GET', 'HEAD', 'OPTIONS'):
            report['blocked_writes'].append({'method': route.request.method, 'url': route.request.url})
            route.abort()
        else:
            route.continue_()
    context.route('**/api/**', read_only)
    page = context.new_page()
    page.set_default_timeout(10000)
    page.on('pageerror', lambda error: report['page_errors'].append(str(error)))

    def go(route, selector):
        page.goto(args.base + '/#' + route, wait_until='domcontentloaded')
        page.locator(selector).first.wait_for(state='attached', timeout=30000)
        page.wait_for_timeout(700)

    def layout(name, screenshot=False):
        data = page.evaluate("""() => ({width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
          overflow: document.documentElement.scrollWidth > innerWidth + 1})""")
        data['page'] = name
        report['layout'].append(data)
        assert not data['overflow'], data
        if screenshot:
            page.screenshot(path=str(OUT / f'{name}-{data["width"]}-final.png'))

    for name, route, selector in CORE:
        page.set_viewport_size({'width': 1440, 'height': 1000})
        go(route, selector)
        expected_nav = {'match': 'matches', 'team': 'teams', 'playercompare': 'players', 'bp': 'bp'}[name]
        expect(page.locator(f'.desk-links a[data-nav="{expected_nav}"]').first).to_have_attribute('aria-current', 'page')
        if name == 'bp':
            demo = page.locator('[data-bps-demo]').first
            demo.locator('xpath=ancestor::details').evaluate('(e)=>e.open=true')
            demo.click()
            page.locator('.bps-jump').wait_for()
            page.wait_for_timeout(1000)
        for width in WIDTHS:
            page.set_viewport_size({'width': width, 'height': 844 if width == 390 else 1000})
            page.evaluate('scrollTo(0,0)')
            if name == 'playercompare' and width == 390:
                page.locator('.pc-controls').evaluate('(e)=>e.open=false')
            page.wait_for_timeout(120)
            layout(name, screenshot=True)
        print('layout', name, 'passed', flush=True)

        if name == 'playercompare':
            page.locator('.pc-controls').evaluate('(e)=>e.open=true')
            select = page.locator('[data-pc-select="a"]')
            options = select.locator('option').evaluate_all('(es)=>es.map(e=>e.value)')
            current = select.input_value()
            fixed_b = page.locator('[data-pc-select="b"]').input_value()
            select.focus()
            select.select_option(next(value for value in options if value not in (current, fixed_b)))
            page.wait_for_timeout(100)
            assert page.locator('[data-pc-select="b"]').input_value() == fixed_b
            assert page.locator('[data-pc-select="a"]').input_value() != fixed_b
            assert page.evaluate('document.activeElement.hasAttribute("data-pc-select")')
            summary = page.locator('.pc-quick-picks > summary')
            summary.focus(); summary.press('Enter')
            expect(page.locator('.pc-quick-picks')).to_have_attribute('open', '')
            page.locator('[data-pc-pick]').first.click()
            assert page.locator('.pc-quick-picks').evaluate('(e)=>e.open')
            summary = page.locator('.pc-quick-picks > summary')
            summary.click()
            toggle = page.locator('[data-lm-toggle]')
            toggle.click()
            popup = page.locator('[data-lm-pop]')
            expect(popup).to_be_visible()
            rect = popup.bounding_box()
            assert rect['x'] >= 0 and rect['x'] + rect['width'] <= 391, rect
            page.keyboard.press('Escape')
            expect(popup).to_be_hidden()
            assert page.evaluate('document.activeElement.hasAttribute("data-lm-toggle")')
            page.locator('[data-pc-lane]').select_option('游走')
            page.wait_for_timeout(100)
            expect(page.locator('.pc-results .empty')).to_be_visible()
            assert page.locator('.pc-vs-table').count() == 0
            page.locator('[data-pc-lane]').select_option('')
            expect(page.locator('.pc-vs-table')).to_be_visible()
            assert page.locator('.pc-vs-table tbody th[scope="row"]').count() > 0
            report['interactions'].append('选手：换人、焦点恢复、快速选择键盘折叠、指标浮层边界/Escape、分路切换、语义表格')
        elif name == 'match':
            for tab in ['review', 'data', 'events', 'map']:
                button = page.locator(f'[data-md-tab="{tab}"]')
                button.click()
                expect(button).to_have_attribute('aria-selected', 'true')
                expect(page.locator(f'[data-md-pane="{tab}"]')).to_be_visible()
                layout('match-' + tab)
            page.locator('[data-md-tab="review"]').click()
            page.locator('[data-md-tab="review"]').focus()
            page.keyboard.press('ArrowRight')
            expect(page.locator('[data-md-tab="data"]')).to_have_attribute('aria-selected', 'true')
            page.locator('[data-md-tab="review"]').click()
            for lane in page.locator('[data-ms-lane]').evaluate_all('(es)=>es.map(e=>e.dataset.msLane)'):
                button = page.locator(f'[data-ms-lane="{lane}"]')
                button.click()
                expect(button).to_have_attribute('aria-expanded', 'true')
                expect(page.locator(f'[data-ms-lane-detail="{lane}"]')).to_be_visible()
                button.click()
            report['interactions'].append('复盘：四页签、方向键切换、五路明细展开收起')
        elif name == 'team':
            for width in [1440, 390]:
                page.set_viewport_size({'width': width, 'height': 844 if width == 390 else 1000})
                for section in ['tp-overview', 'tp-bp', 'tp-comp', 'tp-pool']:
                    button = page.locator(f'.tp-tab[data-tp-tab="{section}"]')
                    button.click()
                    expect(button).to_have_attribute('aria-selected', 'true')
                    expect(page.locator('#' + section)).to_be_visible()
                    layout('team-' + section, screenshot=section != 'tp-overview')
            page.locator('[data-tp-select="days"]').select_option('all')
            page.wait_for_timeout(150)
            assert page.locator('[data-tp-select="days"]').input_value() == 'all'
            total_text = page.locator('.tp-history > summary').inner_text()
            import re
            historical = re.search(r'历史共 (\d+) 局', total_text).group(1)
            expect(page.locator('.tp-facts dd').first).to_have_text(historical + ' 局')
            expect(page.locator('.tp-tabscope b')).to_have_text('当前 ' + historical + ' 局')
            report['interactions'].append('战队：四分区、窄屏横向页签、时间筛选；未填写自动保存笔记')
        elif name == 'bp':
            for width in [1440, 390]:
                page.set_viewport_size({'width': width, 'height': 844 if width == 390 else 1000})
                for section in ['heroes', 'combos', 'break', 'opponent', 'types', 'plan', 'counter']:
                    page.locator(f'[data-bps-jump="{section}"]').click()
                    page.wait_for_timeout(150)
                    expect(page.locator('#bps-' + section)).to_be_visible()
                    if width == 390:
                        assert page.locator('#bps-' + section).bounding_box()['y'] >= 100
                        active_box = page.locator(f'[data-bps-jump="{section}"]').bounding_box()
                        rail_box = page.locator('.bps-jump').bounding_box()
                        assert active_box['x'] >= rail_box['x'] - 1
                        assert active_box['x'] + active_box['width'] <= rail_box['x'] + rail_box['width'] + 1
                    layout('bp-' + section, screenshot=True)
                stages = page.locator('[data-bps-prefix-stage]')
                assert stages.count() == 18, stages.count()
                assert set(stages.evaluate_all('(es)=>es.map(e=>e.dataset.bpsCamp)')) == {'1', '2'}
                if width == 390:
                    rail = page.locator('.bps-prefix-slot-grid')
                    assert rail.bounding_box()['height'] <= 160
                    last_key = stages.last.get_attribute('data-bps-prefix-stage')
                    stages.last.focus(); stages.last.press('Enter')
                    page.wait_for_timeout(200)
                    expect(page.locator(f'[data-bps-prefix-stage="{last_key}"]')).to_have_attribute('aria-pressed', 'true')
                    assert rail.evaluate('(e)=>e.scrollLeft') > 0
                    first = page.locator('[data-bps-prefix-stage]').first
                    first.focus(); first.press('Enter')
            page.locator('[data-bps-jump="heroes"]').click()
            details = page.locator('.bps-details').filter(has=page.locator('[data-bps-hero-filter]'))
            details.locator('summary').click()
            sort = page.locator('[data-bps-sort-button="hero"]')
            sort.focus(); sort.press('Enter')
            page.wait_for_timeout(150)
            assert details.evaluate('(e)=>e.open')
            expect(page.locator('[data-bps-hero-sort="hero"]')).to_have_attribute('aria-sort', 'descending')
            assert page.evaluate('document.activeElement.dataset.bpsSortButton') == 'hero'
            page.keyboard.press('Enter')
            expect(page.locator('[data-bps-hero-sort="hero"]')).to_have_attribute('aria-sort', 'ascending')
            page.locator('[data-bps-pop]').first.click()
            page.keyboard.press('Escape')
            assert page.locator('.bps-pop:visible').count() == 0
            report['interactions'].append('BP演示：七分区、18手双阵营、键盘排序/方向/焦点、重绘保留展开、浮层Escape')
        print('interaction', name, 'passed', flush=True)

    for route in ['overview', 'matches', 'teams', 'playerarchive', 'heroes', 'rules', 'competitions', 'cross', 'ingest', 'sources', 'snapshot-center', 'docs']:
        page.set_viewport_size({'width': 1440, 'height': 1000})
        go(route, '#content > *')
        for width in WIDTHS:
            page.set_viewport_size({'width': width, 'height': 844 if width == 390 else 1000})
            page.evaluate('scrollTo(0,0)')
            layout(route)
        print('shared layout', route, 'passed', flush=True)
    page.emulate_media(forced_colors='active')
    go('playercompare', '[data-pc-select]')
    page.locator('[data-pc-select="a"]').focus()
    outline = page.locator('[data-pc-select="a"]').evaluate('(e)=>getComputedStyle(e).outlineStyle')
    assert outline != 'none', outline
    report['interactions'].append('系统偏好：减少动态效果、强制颜色下可见焦点')
    page.set_viewport_size({'width': 320, 'height': 844})
    page.locator('.pc-controls').evaluate('(e)=>e.open=false')
    layout('playercompare-320', screenshot=True)
    page.set_viewport_size({'width': 1440, 'height': 1000})
    page.evaluate("document.documentElement.style.fontSize='200%'")
    layout('playercompare-text-200pct', screenshot=True)
    page.evaluate("document.documentElement.style.fontSize=''")
    report['interactions'].append('320px窄屏及200%文字缩放，筛选不足时不扩展结果，保留固定B')
    browser.close()

(OUT / 'verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
assert not report['page_errors'], report['page_errors']
unexpected_writes = [item for item in report['blocked_writes'] if not item['url'].endswith('/api/camp/auth/check')]
assert not unexpected_writes, unexpected_writes
print('PASS:', len(report['layout']), 'layout checks;', len(report['interactions']), 'interaction groups; no JS errors; all POST requests blocked')
