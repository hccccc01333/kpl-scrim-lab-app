"""Local lab sample, not a field INP measurement. No mutations reach the API."""
import json
from pathlib import Path
from statistics import median
from playwright.sync_api import sync_playwright
out = Path(__file__).resolve().parents[1] / '_shots' / 'round3'
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
    c.add_init_script("localStorage.setItem('training-tour-complete-v3','1')")
    c.route('**/api/**', lambda r: r.continue_() if r.request.method == 'GET' else r.abort())
    page = c.new_page()
    page.goto('http://127.0.0.1:8766/#playercompare')
    page.locator('[data-pc-select]').first.wait_for(timeout=30000)
    page.wait_for_timeout(1200)
    result = page.evaluate("""()=>({resources:performance.getEntriesByType('resource').map(e=>({name:e.name.split('/').pop().split('?')[0],bytes:e.transferSize})),nodes:document.querySelectorAll('*').length})""")
    samples = []
    for i in range(5):
        samples.append(page.evaluate("""async i=>{const el=document.querySelector('[data-pc-select="a"]');const v=[...el.options].map(e=>e.value);el.value=v[(i+1)%v.length];const t=performance.now();el.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return performance.now()-t;}""", i))
    result['action_to_two_frames_ms'] = samples
    result['description'] = '本机Chromium，页面稳定后换人到两次动画帧；不等同于真实用户INP'
    (out / 'performance-after.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    before = json.loads((out / 'performance-before.json').read_text(encoding='utf-8'))
    summary = {label: {'css': sum(x['name'].endswith('.css') for x in item['resources']), 'requests': len(item['resources']), 'transfer_bytes': sum(x['bytes'] for x in item['resources']), 'nodes': item['nodes'], 'median_action_to_two_frames_ms': round(median(item['action_to_two_frames_ms']), 1)} for label, item in [('before', before), ('after', result)]}
    (out / 'performance-summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    print(summary)
    b.close()
