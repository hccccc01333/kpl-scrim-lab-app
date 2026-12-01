"""Homepage UI verification. Real API reads only; mutation requests never reach the server."""
import copy
import json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:8766/'
OUT = Path(__file__).resolve().parents[1] / '_shots' / 'homepage'
OUT.mkdir(parents=True, exist_ok=True)
report = {'layouts': [], 'interactions': [], 'page_errors': [], 'blocked_writes': []}
SIZES = [(1440, 1000), (1024, 900), (820, 1180), (768, 1024), (390, 844), (320, 844)]

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    def context(**options):
        ctx = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce', **options)
        ctx.add_init_script("localStorage.setItem('training-tour-complete-v3','1')")
        def guard(route):
            if route.request.method == 'GET': route.continue_()
            else:
                report['blocked_writes'].append(route.request.url)
                route.abort()
        ctx.route('**/api/**', guard)
        return ctx
    ctx = context()
    page = ctx.new_page(); page.set_default_timeout(10000)
    page.on('pageerror', lambda error: report['page_errors'].append(str(error)))
    page.goto(BASE + '#overview'); page.locator('.pbr-empty').wait_for()
    def layout(name):
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), name
        assert page.locator('h1').count() == 1
        page.screenshot(path=str(OUT / f'{name}-{page.viewport_size["width"]}.png'), full_page=True)
        report['layouts'].append(f'{name} / {page.viewport_size["width"]}')
    for width, height in SIZES:
        page.set_viewport_size({'width': width, 'height': height})
        assert page.locator('.pbr-empty').bounding_box()['height'] < 280
        layout('empty-final')
    assert not page.locator('.pbr-bar').evaluate('(e)=>e.open')
    page.locator('.pbr-filter-summary').focus(); page.keyboard.press('Enter')
    expect(page.locator('.pbr-period[data-pbr-period="all"]')).to_be_visible()
    assert page.locator('.pbr-period').first.bounding_box()['height'] >= 44
    page.set_viewport_size({'width': 1440, 'height': 1000})
    with page.expect_response(lambda response: '/api/briefing?' in response.url) as response_info:
        page.locator('.pbr-period[data-pbr-period="all"]').click()
    data = response_info.value.json()
    page.locator('.pbr-kpi').first.wait_for()
    expect(page.locator('.pbr-title-meta')).to_have_text('全部历史 · 不限日期')
    assert page.evaluate('document.activeElement.dataset.pbrPeriod') == 'all'
    record = next(m for m in data['metrics'] if m['id'] == 'record')
    expect(page.locator('.pbr-kpi-panel .pbr-section-chip')).to_have_text(f'战绩 {record["sample"]} 局')
    expect(page.locator('.pbr-sample-note')).to_have_text(data['coverage']['note'])
    report['interactions'].append('手机筛选摘要/Enter/44px触控；切周期保留焦点；全部历史及战绩/过程样本口径')
    for width, height in SIZES:
        page.set_viewport_size({'width': width, 'height': height}); page.evaluate('scrollTo(0,0)')
        layout('filled-final')
        if width <= 390:
            expect(page.locator('.pbr-finding-expand').first).to_be_visible()
            assert page.locator('.pbr-kpi-grid').bounding_box()['y'] < 360
            assert page.locator('.pbr-kpi-grid').bounding_box()['y'] + page.locator('.pbr-kpi-grid').bounding_box()['height'] < 620
    # No previous comparable period: disclose the complete original table on demand.
    page.locator('.pbr-metric-overview > summary').click()
    page.locator('[data-pbr-all-metrics]').click()
    expect(page.locator('.pbr-more-metrics')).to_have_attribute('open', '')
    region = page.locator('.pbr-metrics-table-wrap').first
    region.focus(); page.keyboard.press('ArrowRight'); page.wait_for_timeout(150)
    assert region.evaluate('(e)=>e.scrollLeft') > 0
    assert region.locator('th[scope="row"]').count() == 3
    report['interactions'].append('完整指标展开；全部指标入口；语义列/行标题；键盘横向滚动')
    page.locator('.pbr-metric-overview > summary').click()
    page.set_viewport_size({'width': 1440, 'height': 1000})
    finding = page.locator('details.pbr-finding').first
    finding.locator('summary').click()
    fav = finding.locator('[data-pbr-fav-finding]'); key = fav.get_attribute('data-pbr-fav-finding'); fav.click()
    page.locator('[data-pbr-view-mode="fav"]').click()
    assert page.locator('details.pbr-finding').count() == 1
    expect(page.locator(f'[data-finding-id="{key}"]')).to_be_visible()
    page.locator('[data-pbr-view-mode="all"]').click()
    assert page.locator('details.pbr-finding').count() == len(data['findings'])
    report['interactions'].append('发现展开/关注/关注视角/返回全部；仅隔离浏览器本地偏好')
    total = page.locator('.pbr-review-card').count()
    assert page.locator('.pbr-review-card:visible').count() == min(3, total)
    if total > 3:
        page.locator('.pbr-review-more > summary').click()
        assert page.locator('.pbr-review-card:visible').count() == total
        page.locator('.pbr-review-more > summary').click()
    menu = page.locator('.pbr-watch-menu > summary'); menu.click()
    option = page.locator('[data-pbr-sort-option]').nth(1)
    field = option.get_attribute('data-pbr-sort-option'); option.focus(); page.keyboard.press('Enter')
    expect(page.locator(f'[data-pbr-sort-option="{field}"]')).to_have_attribute('aria-selected', 'true')
    assert page.locator('.pbr-watch-menu > summary').evaluate('(e)=>document.activeElement===e')
    hero = page.locator('.pbr-review-card .pbr-roster-hero').first
    hero.click(); expect(page.locator('.pbr-review-card [data-pbr-hero-focus]').first).to_be_visible()
    href = page.locator('.pbr-review-card .pbr-review-actions a').last.get_attribute('href')
    match_key = href.split('/')[1]
    assert page.request.get(BASE + 'api/matches/' + match_key).status == 200
    report['interactions'].append('前三场/完整列表展开；键盘排序/选中/焦点返回；英雄读数；真实复盘来源200')
    page.locator('[data-tb-input="home"]').fill('不存在的对手夹具')
    page.locator('[data-tb-form="home"] button[type="submit"]').click()
    expect(page.locator('.pbr-review-card')).to_have_count(0)
    page.locator('[data-tb-reset="home"]').click()
    expect(page.locator('.pbr-review-card').first).to_be_visible()
    report['interactions'].append('标签关键词检索/零匹配/重置恢复')
    page.set_viewport_size({'width': 1440, 'height': 1000}); page.evaluate('scrollTo(0,0)')
    page.evaluate("document.documentElement.style.fontSize='200%'")
    layout('text-200-final'); page.evaluate("document.documentElement.style.fontSize=''")
    page.emulate_media(forced_colors='active')
    page.locator('.pbr-period[data-pbr-period="all"]').focus()
    assert page.locator('.pbr-period[data-pbr-period="all"]').evaluate('(e)=>getComputedStyle(e).outlineStyle') != 'none'
    page.emulate_media(forced_colors='none')
    report['interactions'].append('200%文字缩放与强制颜色模式可见焦点')
    page.evaluate("location.hash='#playercompare'")
    page.locator('.pc-page').wait_for()
    sheet = page.locator('head > link[href*="overview-design.css"]')
    assert sheet.count() == 1 and sheet.evaluate('(e)=>e.disabled')
    page.evaluate("location.hash='#overview'")
    page.locator('.pbr-kpi').first.wait_for()
    assert sheet.count() == 1 and not sheet.evaluate('(e)=>e.disabled')
    report['interactions'].append('首页专属样式离开禁用、返回复用，不重复加载或影响选手页')
    ctx.close()
    # Loading/error/retry and long fixture: isolated API response, no server mutations.
    ctx = context(); phase = {'ok': False}
    ctx.route('**/api/briefing?*', lambda route: route.fulfill(status=200 if phase['ok'] else 500, json=data if phase['ok'] else {'detail': 'test'}))
    page = ctx.new_page(); page.on('pageerror', lambda error: report['page_errors'].append(str(error)))
    page.goto(BASE + '#overview'); expect(page.locator('.pbr-error')).to_be_visible()
    assert page.locator('.pbr-kpi').count() == 0
    phase['ok'] = True; page.locator('[data-pbr-retry]').click()
    expect(page.locator('.pbr-kpi').first).to_be_visible()
    report['interactions'].append('读取500错误可见/不留旧结论/显式重试恢复')
    ctx.close()
    fixture = copy.deepcopy(data)
    for finding in fixture.get('findings', []):
        finding['title'] = '长中文对手与选手名称<&>排版边界检查' * 5
        finding['foldSummary'] = '完整证据摘要应能自然换行，保持可读。' * 7
    for metric in fixture['metrics']:
        if metric['id'] == 'lead_econ': metric['valueText'] = '+123,456,789 金币'
    ctx = context(has_touch=True)
    ctx.route('**/api/briefing?*', lambda route: route.fulfill(json=fixture))
    page = ctx.new_page(); page.on('pageerror', lambda error: report['page_errors'].append(str(error)))
    page.goto(BASE + '#overview'); page.locator('.pbr-kpi').first.wait_for()
    for width, height in SIZES:
        page.set_viewport_size({'width': width, 'height': height}); layout('long-final')
    report['interactions'].append('长中文/特殊字符/大数字在隔离触摸上下文中不撑宽页面')
    ctx.close(); browser.close()

(OUT / 'verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
assert not report['page_errors'], report['page_errors']
assert all(url.endswith('/api/camp/auth/check') for url in report['blocked_writes']), report['blocked_writes']
print(f'PASS: {len(report["layouts"])} layouts, {len(report["interactions"])} interaction groups; no page errors; API writes blocked')
