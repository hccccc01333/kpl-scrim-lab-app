"""只读诊断：为什么客户端说「已经是最新版本」，但明明已经发了新版。

更新器会同时读所有镜像，然后**挑版本号最高的一份**（不是"谁先返回用谁"）。
所以只要赛训组那台机器只能连上落后的镜像，就会判定"已是最新" —— 而界面上
只会显示结论，不会告诉你哪条通道失败、哪条返回了旧版本。

本脚本按更新器同样的口径逐条探测，并给出最终判定与缓存状态：

    python scripts/diagnose_update_channel.py
    python scripts/diagnose_update_channel.py --current 3.5.5
    python scripts/diagnose_update_channel.py --clear-cache     # 清掉 6 小时清单缓存

安装版机器上这样跑（脚本随包发布）::

    runtime\\python.exe scripts\\diagnose_update_channel.py

探测是只读的；只有显式传 ``--clear-cache`` 才会删掉 ``data/update_cache.json``。
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

DEFAULT_URLS = (
    'https://gitee.com/Rainfun42/kpl-scrim-lab-app/raw/main/update.json',
    'https://github.com/hccccc01333/kpl-scrim-lab-app/releases/latest/download/update.json',
    'https://raw.githubusercontent.com/hccccc01333/kpl-scrim-lab-app/main/update.json',
)


def read_current_version() -> str:
    try:
        text = (ROOT / 'version.py').read_text(encoding='utf-8')
        for line in text.splitlines():
            if line.startswith('VERSION'):
                return line.split('=', 1)[1].strip().strip('\'"')
    except OSError:
        pass
    return ''


def manifest_urls() -> list[str]:
    try:
        config = json.loads((ROOT / 'update_config.json').read_text(encoding='utf-8'))
        urls = config.get('manifestUrls') or config.get('urls') or []
        if urls:
            return [str(url) for url in urls]
    except (OSError, ValueError):
        pass
    return list(DEFAULT_URLS)


def parse_version(value: str) -> tuple:
    parts = []
    for chunk in str(value).lstrip('vV').replace('-', '.').split('.'):
        parts.append(int(chunk) if chunk.isdigit() else 0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


def probe(url: str, timeout: float) -> dict:
    started = time.time()
    try:
        request = urllib.request.Request(url, headers={'User-Agent': 'KPL-Scrim-Lab-Updater/1.0'})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read(2 * 1024 * 1024)
        manifest = json.loads(raw.decode('utf-8'))
        return {'url': url, 'ok': True, 'elapsed': time.time() - started,
                'version': str(manifest.get('version') or ''),
                'minVersion': str(manifest.get('minVersion') or ''),
                'hasFull': bool(manifest.get('full')),
                'patchUrl': str((manifest.get('patch') or {}).get('url') or '')}
    except Exception as error:  # noqa: BLE001 - 逐条报告，不中断
        return {'url': url, 'ok': False, 'elapsed': time.time() - started,
                'error': f'{type(error).__name__}: {error}'}


def cache_state() -> dict:
    path = ROOT / 'data' / 'update_cache.json'
    if not path.is_file():
        return {'path': str(path), 'exists': False}
    try:
        payload = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError) as error:
        return {'path': str(path), 'exists': True, 'error': str(error)}
    checked = payload.get('checkedAt') or 0
    manifest = payload.get('manifest') or {}
    age = time.time() - float(checked or 0)
    return {'path': str(path), 'exists': True, 'ageHours': round(age / 3600, 1),
            'fresh': age < 6 * 3600, 'version': str(manifest.get('version') or ''),
            'source': str(payload.get('source') or '')}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='更新通道只读诊断')
    parser.add_argument('--current', help='当前客户端版本（默认读 version.py）')
    parser.add_argument('--timeout', type=float, default=3.0,
                        help='与更新器一致的超时秒数（默认 3）')
    parser.add_argument('--clear-cache', action='store_true', help='删除清单缓存后重判')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    current = args.current or read_current_version()
    cache = cache_state()
    if args.clear_cache:
        Path(cache['path']).unlink(missing_ok=True)
        cache = cache_state()

    results = [probe(url, args.timeout) for url in manifest_urls()]
    reachable = [item for item in results if item['ok']]
    best = max(reachable, key=lambda item: parse_version(item['version'])) if reachable else None

    report = {'currentVersion': current, 'timeout': args.timeout, 'cache': cache,
              'mirrors': results, 'best': best}
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0

    print(f'当前客户端版本：{current or "（未读到）"}')
    print(f'探测超时：{args.timeout}s（与更新器一致）')
    print('-' * 74)
    for item in results:
        host = item['url'].split('/')[2]
        if item['ok']:
            print(f'  [通] {host:22} {item["elapsed"]:5.1f}s  清单版本 {item["version"]:8} '
                  f'minVersion {item["minVersion"] or "—"}  full={"有" if item["hasFull"] else "无"}')
        else:
            print(f'  [断] {host:22} {item["elapsed"]:5.1f}s  {item["error"][:70]}')
    print('-' * 74)

    if not best:
        print('结论：所有更新源都连不上 —— 客户端会提示「没能连上更新源」，或沿用上次缓存。')
        print('      处理：确认这台机器能访问 gitee.com 或 github.com；必要时换网络/加代理。')
        return 1

    print(f'更新器实际会采用：{best["version"]}（来自 {best["url"].split("/")[2]}）')
    available = parse_version(best['version']) > parse_version(current)
    blocked = bool(best['minVersion']) and parse_version(current) < parse_version(best['minVersion'])
    if available and not blocked:
        print(f'判定：有新版本 {best["version"]}，可以更新。')
    elif available and blocked:
        print(f'判定：有 {best["version"]}，但当前版本低于 minVersion {best["minVersion"]}，'
              '必须装完整包。')
    else:
        print(f'判定：视为「已是最新」—— 因为能连上的最高版本 {best["version"]} '
              f'不高于当前 {current}。')
        if len(reachable) < len(results):
            print('      注意：有通道连不上。若你能连的是落后镜像（如 Gitee），')
            print('      就会永远显示「已是最新」——需要把新版同步到那条通道。')
    print()
    if cache['exists']:
        freshness = '仍在 6 小时有效期内' if cache.get('fresh') else '已过期'
        print(f'清单缓存：{cache["version"]}（{cache.get("ageHours")} 小时前，{freshness}）')
        print('      手动点「检查更新」会带 force 参数，跳过这份缓存；自动检查则会复用。')
    else:
        print('清单缓存：无')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
