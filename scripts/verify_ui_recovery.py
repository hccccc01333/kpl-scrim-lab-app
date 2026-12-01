"""Failure/recovery tests. All mutation requests are mocked or blocked, never sent to the server."""
import copy
import json
import time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:8766/'
OUT = Path(__file__).resolve().parents[1] / '_shots' / 'round3'
OUT.mkdir(parents=True, exist_ok=True)
report = {'cases': [], 'unmocked_posts': [], 'errors': []}
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    def context():
        ctx = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
        ctx.add_init_script("localStorage.setItem('training-tour-complete-v3','1')")
        def guard(route):
            if route.request.method == 'GET': route.continue_()
            else:
                report['unmocked_posts'].append(route.request.url)
                route.abort()
        ctx.route('**/api/**', guard)
        return ctx
    ctx = context()
    reads = {'n': 0, 'ready': False}
    def rules_failure(route):
        reads['n'] += 1
        route.fulfill(status=200 if reads['ready'] else 500, json={'revision': 1, 'subjects': {}, 'viewMetrics': {}})
    ctx.route('**/api/v3/grade-rules', rules_failure)
    page = ctx.new_page(); page.set_default_timeout(10000)
    page.on('pageerror', lambda e: report['errors'].append(str(e)))
    page.goto(BASE + '#playercompare')
    expect(page.locator('[data-pc-rules-retry]')).to_be_visible()
    page.wait_for_timeout(1100)
    assert reads['n'] == 1, reads
    page.screenshot(path=str(OUT / 'rules-error.png'))
    reads['ready'] = True
    page.locator('[data-pc-rules-retry]').click()
    expect(page.locator('[data-pc-rules-retry]')).to_have_count(0)
    assert reads['n'] == 2
    report['cases'].append('读取500后停止自动重试；显式重试成功恢复')
    ctx.close()

    ctx = context()
    doc = {'revision': 1, 'subjects': {}, 'viewMetrics': {}}
    posts = []; phase = {'value': '500'}
    def rules_save(route):
        if route.request.method == 'GET':
            route.fulfill(json=copy.deepcopy(doc)); return
        posts.append(json.loads(route.request.post_data))
        value = phase['value']
        if value == 'offline': route.abort(); return
        if value == '500': route.fulfill(status=500, json={'detail': '隔离测试：服务暂不可用，请重试。'}); return
        if value == '409': route.fulfill(status=409, json={'detail': 'conflict'}); return
        time.sleep(.2)
        doc.update(copy.deepcopy(posts[-1])); doc['revision'] = 3
        route.fulfill(json={'revision': 3})
    ctx.route('**/api/v3/grade-rules', rules_save)
    page = ctx.new_page(); page.set_default_timeout(10000)
    page.on('pageerror', lambda e: report['errors'].append(str(e)))
    page.goto(BASE + '#playercompare')
    page.locator('[data-lm-toggle]').wait_for()
    page.wait_for_timeout(400)
    page.locator('[data-lm-toggle]').click()
    box = page.locator('[data-lm-option]:enabled').first
    box.set_checked(not box.is_checked())
    selected = page.locator('[data-lm-option]:checked').evaluate_all('(es)=>es.map(e=>e.dataset.lmOption)')
    page.locator('[data-lm-done]').click()
    expect(page.locator('[data-lm-feedback]')).to_contain_text('隔离测试')
    assert page.locator('[data-lm-option]:checked').evaluate_all('(es)=>es.map(e=>e.dataset.lmOption)') == selected
    report['cases'].append('保存500：错误可见且保留勾选，可再次提交')
    page.keyboard.press('Escape')
    expect(page.locator('.pc-notices')).to_contain_text('保存失败')
    lane = page.locator('[data-lm-picker]').get_attribute('data-lm-lane')
    name_a = page.locator('[data-pc-select="a"]').input_value()
    name_b = page.locator('[data-pc-select="b"]').input_value()
    alternatives = page.locator('[data-pc-select="b"] option').evaluate_all('(es)=>es.map(e=>e.value)')
    page.locator('[data-pc-select="b"]').select_option(next(n for n in alternatives if n not in [name_a, name_b]))
    page.locator('[data-lm-toggle]').click()
    assert page.locator('[data-lm-option]:checked').evaluate_all('(es)=>es.map(e=>e.dataset.lmOption)') == selected
    page.keyboard.press('Escape')
    for candidate in alternatives:
        if candidate in [name_a, page.locator('[data-pc-select="b"]').input_value()]: continue
        page.locator('[data-pc-select="a"]').select_option(candidate)
        if page.locator('[data-lm-picker]').get_attribute('data-lm-lane') != lane: break
    assert page.locator('[data-lm-picker]').get_attribute('data-lm-lane') != lane
    page.locator('[data-pc-select="a"]').select_option(name_a)
    page.locator('[data-lm-toggle]').click()
    assert page.locator('[data-lm-option]:checked').evaluate_all('(es)=>es.map(e=>e.dataset.lmOption)') == selected
    report['cases'].append('失败后换B与跨分路换A再返回，草稿和错误随分路保留')
    phase['value'] = '409'
    page.locator('[data-lm-done]').click()
    expect(page.locator('[data-lm-reload]')).to_be_visible()
    doc.update({'revision': 2, 'subjects': {'中路': {'remote_test': {'active': False}}}, 'viewMetrics': {'中路': ['kda']}})
    page.locator('[data-lm-reload]').click()
    expect(page.locator('[data-lm-feedback]')).to_contain_text('本次勾选已保留')
    assert page.locator('[data-lm-option]:checked').evaluate_all('(es)=>es.map(e=>e.dataset.lmOption)') == selected
    report['cases'].append('409：显式读取最新revision/subjects，保留本次勾选，不自动覆盖远端')
    phase['value'] = 'ok'
    page.locator('[data-lm-done]').evaluate('(e)=>{e.dispatchEvent(new MouseEvent("click",{bubbles:true}));e.dispatchEvent(new MouseEvent("click",{bubbles:true}));}')
    expect(page.locator('.pc-notices')).to_contain_text('已保存')
    expect(page.locator('[data-lm-pop]')).to_be_hidden()
    page.wait_for_timeout(100)
    assert len(posts) == 3, len(posts)
    assert posts[-1]['revision'] == 2
    assert posts[-1]['subjects'] == doc['subjects']
    assert posts[-1]['viewMetrics']['中路'] == ['kda']
    assert selected in list(posts[-1]['viewMetrics'].values())
    assert page.evaluate('document.activeElement.hasAttribute("data-lm-toggle")')
    report['cases'].append('成功：新revision提交、单次请求、关闭浮层与焦点返回、可读成功状态')
    page.locator('[data-lm-toggle]').click()
    phase['value'] = 'offline'
    page.locator('[data-lm-done]').click()
    expect(page.locator('[data-lm-feedback]')).to_contain_text('网络连接中断')
    assert page.locator('[data-lm-option]:checked').evaluate_all('(es)=>es.map(e=>e.dataset.lmOption)') == selected
    page.screenshot(path=str(OUT / 'save-offline.png'))
    report['cases'].append('断网：错误可见、勾选保留、保存按钮恢复可用')
    assert page.locator('[data-lm-done]').is_enabled()
    page.evaluate("""()=>{const original=window.fetch;window.fetch=(url,options)=>String(url).includes('/api/v3/grade-rules') && options?.method==='POST' ? new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Timed out','AbortError')),{once:true})) : original(url,options);}""")
    page.locator('[data-lm-done]').click()
    expect(page.locator('[data-lm-feedback]')).to_contain_text('请求超时', timeout=15000)
    assert page.locator('[data-lm-done]').is_enabled()
    report['cases'].append('12秒请求超时后保留勾选，释放提交锁并允许重试')
    page.evaluate("""()=>{window.fetch=()=>Promise.resolve({ok:true,status:200,json:()=>new Promise(()=>{})});}""")
    page.locator('[data-lm-done]').click()
    expect(page.locator('[data-lm-feedback]')).to_contain_text('请求超时', timeout=15000)
    assert page.locator('[data-lm-done]').is_enabled()
    assert page.locator('[data-lm-option]:checked').evaluate_all('(es)=>es.map(e=>e.dataset.lmOption)') == selected
    report['cases'].append('已收到200响应头但响应体停滞，12秒后仍释放锁并保留勾选')
    page.evaluate("""()=>{window.fetch=()=>new Promise((resolve,reject)=>{window.rejectPendingSave=reject;});}""")
    page.locator('[data-lm-done]').click()
    expect(page.locator('[data-lm-picker]')).to_have_attribute('aria-busy','true')
    for candidate in alternatives:
        if candidate in [name_a, page.locator('[data-pc-select="b"]').input_value()]: continue
        page.locator('[data-pc-select="a"]').select_option(candidate)
        if page.locator('[data-lm-picker]').get_attribute('data-lm-lane') != lane: break
    expect(page.locator('[data-lm-picker]')).to_have_attribute('aria-busy','true')
    expect(page.locator('[data-lm-done]')).to_be_disabled()
    page.locator('[data-lm-toggle]').click()
    expect(page.locator('[data-lm-feedback]')).to_contain_text(lane)
    page.evaluate("window.rejectPendingSave(new TypeError('Isolated offline fixture'))")
    expect(page.locator('[data-lm-done]')).to_be_enabled()
    expect(page.locator('.pc-notices')).to_contain_text(lane)
    page.keyboard.press('Escape')
    page.locator('[data-pc-select="a"]').select_option(name_a)
    page.locator('[data-lm-toggle]').click()
    assert page.locator('[data-lm-option]:checked').evaluate_all('(es)=>es.map(e=>e.dataset.lmOption)') == selected
    expect(page.locator('[data-lm-feedback]')).to_contain_text('网络连接中断')
    report['cases'].append('保存期间跨分路重绘保持提交锁，失败释放当前控件且原分路草稿仍在')
    ctx.close()
    browser.close()
(OUT / 'recovery.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
assert not report['unmocked_posts'], report['unmocked_posts']
assert not report['errors'], report['errors']
print('PASS:', len(report['cases']), 'recovery cases; all writes mocked; no page errors')
