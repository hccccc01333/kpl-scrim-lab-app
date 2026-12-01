"""Avatar regression: catalog index unavailable/late; real image bytes, not image markup alone."""
import copy
import json
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:8766/'
OUT = Path(__file__).resolve().parents[1] / '_shots' / 'homepage'
data = json.load(urllib.request.urlopen(BASE + 'api/briefing?period=custom&from=2000-01-01&to=2099-12-31&source=db,bundle', timeout=15))
metadata = json.load(urllib.request.urlopen(BASE + 'api/metadata', timeout=15))
print('Read fixtures', flush=True)
report = {'checks': [], 'page_errors': [], 'blocked_writes': []}

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    def context():
        ctx = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
        ctx.add_init_script("localStorage.setItem('training-tour-complete-v3','1')")
        def guard(route):
            if route.request.method == 'GET': route.continue_()
            else: report['blocked_writes'].append(route.request.url); route.abort()
        ctx.route('**/api/**', guard)
        return ctx
    ctx = context()
    ctx.route('**/api/metadata*', lambda route: route.abort())
    page = ctx.new_page(); page.set_default_timeout(12000)
    page.on('pageerror', lambda error: report['page_errors'].append(str(error)))
    page.goto(BASE + '#overview')
    page.locator('.pbr-period[data-pbr-period="all"]').click()
    page.locator('.pbr-review-card').first.wait_for()
    def loaded(card):
        card.scroll_into_view_if_needed()
        assert card.locator('.pbr-roster-hero').count() == 10
        assert card.locator('.portrait-placeholder').count() == 0
        expect(card.locator('img.pbr-roster-portrait')).to_have_count(10)
        for img in card.locator('img.pbr-roster-portrait').all():
            img.scroll_into_view_if_needed()
            page.wait_for_function('(img)=>img.complete && img.naturalWidth>0', arg=img.element_handle(), timeout=12000)
        assert card.locator('img.pbr-roster-portrait').evaluate_all('(imgs)=>imgs.every(img=>img.complete && img.naturalWidth>0)')
    cards = page.locator('.pbr-review-grid').first.locator('.pbr-review-card')
    for i in range(cards.count()): loaded(cards.nth(i))
    print('30 current portraits loaded', flush=True)
    page.locator('.pbr-review-grid').first.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT / 'avatars-fixed-desktop.png'))
    page.locator('.pbr-review-grid').first.screenshot(path=str(OUT / 'avatars-restored.png'))
    report['checks'].append('英雄索引请求失败时，首三场30张真实头像全部解码成功，无文字占位')
    page.locator('.pbr-review-more > summary').click()
    loaded(page.locator('.pbr-review-more .pbr-review-card').last)
    report['checks'].append('展开其余对局后，末场十张头像实际加载成功')
    page.locator('.pbr-watch-menu > summary').click()
    page.locator('[data-pbr-sort-option]').nth(1).click()
    loaded(page.locator('.pbr-review-card').first)
    page.locator('[data-tb-input="home"]').fill('不存在的对手夹具')
    page.locator('[data-tb-form="home"] button[type="submit"]').click()
    expect(page.locator('.pbr-review-card')).to_have_count(0)
    page.locator('[data-tb-reset="home"]').click()
    loaded(page.locator('.pbr-review-card').first)
    report['checks'].append('排序、标签筛选与清除后的真实头像继续可见')
    page.locator('.pbr-period[data-pbr-period="month"]').click()
    loaded(page.locator('.pbr-review-card').first)
    page.set_viewport_size({'width': 390, 'height': 844})
    loaded(page.locator('.pbr-review-card').first)
    page.locator('.pbr-review-card').first.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT / 'avatars-fixed-mobile.png'))
    report['checks'].append('切换周期及390px手机布局后，十张头像真实加载且阵容不溢出')
    print('Current-payload interactions passed', flush=True)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    ctx.close()

    # Legacy response without icon: keep input, focus, selection, disclosure and DOM while late metadata arrives.
    legacy = copy.deepcopy(data)
    for field in legacy['watchFields']:
        for card in field['items']:
            for key in ['rosterPlayers', 'foePlayers']:
                for player in card.get(key, []): player.pop('icon', None)
    ctx = context()
    ctx.route('**/api/briefing?*', lambda route: route.fulfill(json=legacy))
    # Leave the shell's source=db health probe running; only hold the actual hero-index request.
    ctx.add_init_script("""(()=>{const original=window.fetch;const pending=[];const meta=""" + json.dumps(metadata, ensure_ascii=True) + """;window.finishPortraitMetadata=()=>pending.splice(0).forEach(resolve=>resolve(new Response(JSON.stringify(meta),{headers:{'Content-Type':'application/json'}})));window.fetch=(url,options)=>{const u=new URL(String(url),location.href);return u.pathname==='/api/metadata' && u.searchParams.get('source')!=='db'?new Promise(resolve=>pending.push(resolve)):original(url,options);};})()""")
    page = ctx.new_page(); page.set_default_timeout(12000)
    page.on('pageerror', lambda error: report['page_errors'].append(str(error)))
    page.goto(BASE + '#overview'); page.locator('.pbr-review-card').first.wait_for()
    first = page.locator('.pbr-review-card').first
    expect(first.locator('.portrait-placeholder')).to_have_count(10)
    page.locator('.pbr-review-more > summary').click()
    first.locator('.pbr-roster-hero').first.click()
    search = page.locator('[data-tb-input="home"]'); search.fill('未提交的检索内容'); search.focus()
    page.evaluate("window.originalAvatarCard=document.querySelector('.pbr-review-card');window.originalSearch=document.querySelector('[data-tb-input=home]');window.finishPortraitMetadata();")
    expect(first.locator('img.pbr-roster-portrait')).to_have_count(10)
    assert page.evaluate("window.originalAvatarCard===document.querySelector('.pbr-review-card') && window.originalSearch===document.activeElement")
    assert search.input_value() == '未提交的检索内容'
    assert page.locator('.pbr-review-more').evaluate('(e)=>e.open')
    expect(first.locator('[data-pbr-hero-focus]')).to_be_visible()
    loaded(first)
    report['checks'].append('旧数据索引晚到时原位补齐头像，不重绘卡片、不丢输入/焦点/展开/英雄选中')
    ctx.close(); browser.close()

(OUT / 'portraits-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
assert not report['page_errors'], report['page_errors']
assert all(url.endswith('/api/camp/auth/check') for url in report['blocked_writes']), report['blocked_writes']
print(f'PASS: {len(report["checks"])} avatar groups, actual images decoded, no page errors, writes blocked')
