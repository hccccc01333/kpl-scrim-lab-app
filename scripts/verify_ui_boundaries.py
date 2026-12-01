"""Read-only edge and chart tests. Boundary fixtures exist only in the browser context."""
import copy
import json
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
BASE = 'http://127.0.0.1:8766/'
OUT = Path(__file__).resolve().parents[1] / '_shots' / 'round3'
report = {'cases': [], 'page_errors': []}
board = json.load(urllib.request.urlopen(BASE + 'api/v3/players-board'))
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
    c.add_init_script("localStorage.setItem('training-tour-complete-v3','1')")
    c.route('**/api/**',lambda r:r.continue_() if r.request.method=='GET' else r.abort())
    page = c.new_page(); page.set_default_timeout(10000)
    page.on('pageerror',lambda e:report['page_errors'].append(str(e)))
    page.goto(BASE + '#playercompare')
    page.locator('[data-pc-select]').first.wait_for()
    page.wait_for_timeout(500)
    counts = page.locator('[data-pc-comparable]')
    a = int(page.locator('[data-pc-score-a]').get_attribute('data-pc-score-a'))
    z = int(page.locator('[data-pc-score-b]').get_attribute('data-pc-score-b'))
    assert a + z + int(counts.get_attribute('data-pc-tied')) == int(counts.get_attribute('data-pc-comparable'))
    page.evaluate('window.pcHeader=document.querySelector(".pc-page-head");window.pcShell=document.querySelector(".pc-page")')
    first = page.locator('[data-pc-select="a"]'); current = first.input_value()
    fixed = page.locator('[data-pc-select="b"]').input_value()
    names = first.locator('option').evaluate_all('(es)=>es.map(e=>e.value)')
    first.select_option(next(n for n in names if n not in [current, fixed]))
    assert page.evaluate('window.pcHeader===document.querySelector(".pc-page-head") && window.pcShell===document.querySelector(".pc-page")')
    assert page.locator('[data-pc-select="b"]').input_value() == fixed
    selected = [page.locator('[data-pc-select="a"]').input_value(), fixed]
    page.reload();page.locator('[data-pc-select]').first.wait_for()
    assert [page.locator('[data-pc-select="a"]').input_value(),page.locator('[data-pc-select="b"]').input_value()] == selected
    report['cases'].append('有效项计数恒等式；固定B；保留页头/页面节点；刷新恢复双方')
    page.locator('[data-pc-jump="04"]').click()
    point = page.locator('.pc-line-dot').first
    point.focus()
    expect(page.locator('#pc-readout')).to_be_visible()
    page.keyboard.press('Enter');page.mouse.move(4,4)
    expect(page.locator('#pc-readout')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('#pc-readout')).to_have_count(0)
    values = page.locator('[data-pc-chart-key="recent"]')
    assert values.locator('tbody').count() == 0
    values.locator('summary').click()
    expect(values.locator('tbody tr').first).to_be_visible()
    link = values.locator('a[href^="#match/"]').first
    assert link.count() == 1
    match_key = link.get_attribute('href').split('#match/',1)[1]
    assert page.request.get(BASE + 'api/matches/' + match_key).status == 200
    report['cases'].append('图表焦点/Enter锁定/Escape；按需生成读数表；来源链接实际200')
    for width in [390,320]:
        page.set_viewport_size({'width':width,'height':844});page.evaluate('scrollTo(0,0)')
        page.locator('.pc-controls').evaluate('(e)=>e.open=false')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        assert page.locator('.pc-vs-val').first.bounding_box()['y'] < 820
    report['cases'].append('手机首屏出现有效读数，320/390无页面溢出')
    for route, css in [('rules','rules-center.css'),('snapshot-center','snapshot-center.css'),('sources','datasource.css'),('source-health','source-health.css'),('metrics-observe','metrics-observe.css'),('matching','matching.css'),('teamheroes','team-hero-insight.css')]:
        page.goto(BASE + '#' + route)
        page.locator('#content > *').first.wait_for()
        page.wait_for_timeout(500)
        page.wait_for_function('(css)=>[...document.head.querySelectorAll("link")].some(e=>e.href.includes(css) && !e.disabled)',arg=css)
        assert page.locator(f'head > link[href*="{css}"]').count() == 1, (route,css)
        for width in [1440,390]:
            page.set_viewport_size({'width':width,'height':1000 if width==1440 else 844})
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), (route,width)
    report['cases'].append('7个延迟样式页面均加载一份样式，桌面/手机无页面溢出')
    c.close()
    fixture = copy.deepcopy(board)
    for i,m in enumerate(fixture['identity']['members']):m['label']=m['name']='超长中文选手名称与特殊字符<&>边界测试' + str(i)
    for player in fixture['players']:player['gpm']=123456789.12
    for empty in [False,True]:
        ctx=b.new_context(viewport={'width':390,'height':844},has_touch=True,reduced_motion='reduce')
        ctx.add_init_script("localStorage.setItem('training-tour-complete-v3','1')")
        ctx.route('**/api/**',lambda r:r.continue_() if r.request.method=='GET' else r.abort())
        payload = copy.deepcopy(fixture)
        if empty:payload['players']=[]
        ctx.route('**/api/v3/players-board*',lambda r,request,data=payload:r.fulfill(json=data))
        ctx.route('**/api/v3/grade-rules',lambda r:r.fulfill(json={'revision':1,'subjects':{},'viewMetrics':{lane:['gpm','kda'] for lane in ['游走','中路','对抗路','发育路','打野·野核']}}))
        page=ctx.new_page();page.set_default_timeout(10000);page.on('pageerror',lambda e:report['page_errors'].append(str(e)))
        page.goto(BASE + '#playercompare');page.locator('.pc-page').wait_for();page.wait_for_timeout(600)
        for width in [320,390,1024]:
            page.set_viewport_size({'width':width,'height':844})
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(empty,width)
        page.set_viewport_size({'width':390,'height':844})
        page.screenshot(path=str(OUT / ('empty-390.png' if empty else 'long-large-390.png')))
        if not empty:
            point=page.locator('[data-pc-tip]').first;point.tap()
            expect(page.locator('#pc-readout')).to_be_visible()
            page.keyboard.press('Escape')
        else:expect(page.locator('.empty')).to_be_visible()
        ctx.close()
    report['cases'].append('隔离长中文/特殊字符/大数字/空数据，320/390/1024；触摸点读')
    b.close()
(OUT / 'boundaries.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
assert not report['page_errors'],report['page_errors']
print('PASS:',len(report['cases']),'boundary/continuity/chart groups')
