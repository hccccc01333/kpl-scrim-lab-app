"""把当前版本同步到 Gitee 通道（一条命令）。

Gitee 是国内主通道：客户端 ``update_config.json`` 把
``gitee.com/<owner>/<repo>/raw/main/update.json`` 排在第一位。它一旦落后，
能连 Gitee、连不上 GitHub 的机器就会一直显示「已是最新」—— 3.5.5 那次就是
这么卡住的（Gitee 清单停在 3.5.5，客户端也正好是 3.5.5）。

这个脚本把上次纯手工的步骤固化下来：

1. 建（或复用）Gitee Release ``v<版本>``；
2. 上传增量包 ``patch-<版本>.zip``（自动更新只需这一个）；
3. 把仓库根的 ``update.json`` 换成 **Gitee 专用清单**（下载地址指向 Gitee
   附件，而不是 GitHub）；
4. 回读校验：清单版本、补丁可下载性、字节数是否与本地一致。

用法::

    set GITEE_API=<你的 Gitee 私人令牌>
    python scripts/make_release.py                 # 先本地构建
    python scripts/publish_gitee.py --dry-run      # 只看计划
    python scripts/publish_gitee.py                # 真正同步
    python scripts/publish_gitee.py --skip-upload  # 只核对/换清单，不重传文件

注意：

* Gitee 附件**单文件上限 100 MB**。``full.zip``（约 170 MB）和
  ``setup.exe``（约 132 MB）传不上去，脚本会跳过并提示；完整包继续以 GitHub
  发布为准，只是清单里的 full 地址指向 GitHub。
* 全程幂等：同名附件会先删再传，清单按当前 sha 提交，重复执行安全。
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import urllib.request
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

GITEE_LIMIT = 100 * 1024 * 1024  # 附件单文件上限
UPLOAD_NAMES = ('patch-{version}.zip', 'update.json',
                'KPL-Scrim-Lab-{version}-setup.exe.sha256')


def log(message: str = '') -> None:
    print(message, flush=True)


def read_version() -> str:
    text = (ROOT / 'version.py').read_text(encoding='utf-8')
    for line in text.splitlines():
        if line.startswith('VERSION'):
            return line.split('=', 1)[1].strip().strip('\'"')
    raise SystemExit('version.py 里找不到 VERSION')


def build_gitee_manifest(manifest: dict, version: str, owner: str, repo: str) -> dict:
    """把本地清单改写成 Gitee 通道可用的一份（下载地址绝对化到 Gitee）。"""
    data = json.loads(json.dumps(manifest, ensure_ascii=False))
    base = f'https://gitee.com/{owner}/{repo}/releases/download/v{version}/'
    data['patch']['url'] = base + f'patch-{version}.zip'
    # 完整包超出 Gitee 附件上限，落到 GitHub 发布页（只有 < minVersion 的极老客户端会用到）。
    data['full']['url'] = ('https://github.com/hccccc01333/kpl-scrim-lab-app/releases/download/'
                           f'v{version}/KPL-Scrim-Lab-{version}-full.zip')
    return data


class Gitee:
    def __init__(self, token: str, owner: str, repo: str, timeout: int = 60):
        self.token = token
        self.owner = owner
        self.repo = repo
        self.timeout = timeout
        self.api = f'https://gitee.com/api/v5/repos/{owner}/{repo}'
        self.session = requests.Session()

    def _params(self, extra: dict | None = None) -> dict:
        params = {'access_token': self.token}
        if extra:
            params.update(extra)
        return params

    def get(self, path: str, **params):
        return self.session.get(f'{self.api}{path}', params=self._params(params),
                                timeout=self.timeout)

    def releases(self) -> list:
        response = self.get('/releases', per_page=100)
        response.raise_for_status()
        return response.json()

    def ensure_release(self, version: str, name: str, body: str) -> dict:
        tag = f'v{version}'
        for release in self.releases():
            if release.get('tag_name') == tag:
                log(f'  复用已有 Release {tag}（id={release["id"]}）')
                return release
        response = self.session.post(
            f'{self.api}/releases',
            data=self._params({'tag_name': tag, 'name': name, 'body': body,
                               'target_commitish': 'main', 'prerelease': 'false'}),
            timeout=self.timeout)
        if response.status_code >= 300:
            raise SystemExit(f'创建 Release 失败：{response.status_code} {response.text[:300]}')
        release = response.json()
        log(f'  已创建 Release {tag}（id={release["id"]}）')
        return release

    def assets(self, release_id) -> list:
        response = self.get(f'/releases/{release_id}')
        response.raise_for_status()
        return response.json().get('assets') or []

    def delete_asset(self, release_id, asset_id) -> None:
        self.session.delete(f'{self.api}/releases/{release_id}/attach_files/{asset_id}',
                            params=self._params(), timeout=self.timeout)

    def upload(self, release_id, name: str, path: Path) -> None:
        if path.stat().st_size > GITEE_LIMIT:
            log(f'  跳过 {name}：{path.stat().st_size / 1048576:.1f} MB 超过 Gitee 单文件上限 100 MB')
            return
        for asset in self.assets(release_id):
            if asset.get('name') == name:
                self.delete_asset(release_id, asset.get('id'))
        with open(path, 'rb') as handle:
            response = self.session.post(
                f'{self.api}/releases/{release_id}/attach_files',
                params=self._params(), files={'file': (name, handle)}, timeout=1800)
        if response.status_code >= 300:
            raise SystemExit(f'上传 {name} 失败：{response.status_code} {response.text[:300]}')
        log(f'  已上传 {name}（{path.stat().st_size / 1048576:.1f} MB）')

    def read_manifest(self) -> tuple[dict, str]:
        response = self.get('/contents/update.json', ref='main')
        response.raise_for_status()
        payload = response.json()
        content = base64.b64decode(payload['content']).decode('utf-8')
        return json.loads(content), payload['sha']

    def write_manifest(self, data: dict, sha: str, message: str) -> None:
        content = json.dumps(data, ensure_ascii=False, indent=2).encode('utf-8')
        response = self.session.put(
            f'{self.api}/contents/update.json',
            data=self._params({'content': base64.b64encode(content).decode(),
                               'message': message, 'branch': 'main', 'sha': sha}),
            timeout=self.timeout)
        if response.status_code >= 300:
            raise SystemExit(f'写入 update.json 失败：{response.status_code} {response.text[:300]}')


def changelog_body(version: str) -> str:
    path = ROOT / 'CHANGELOG.md'
    if not path.is_file():
        return ''
    lines = path.read_text(encoding='utf-8').splitlines()
    import re
    start = next((i + 1 for i, line in enumerate(lines)
                  if re.match(r'^##\s+\[' + re.escape(version) + r'\]', line.strip())), None)
    if start is None:
        return ''
    body = []
    for line in lines[start:]:
        stripped = line.strip()
        if stripped.startswith('## '):
            break
        if stripped.startswith('- '):
            body.append(stripped)
        elif stripped.startswith('### '):
            body.append(f'### {stripped[4:]}')
    return '\n'.join(body).strip()


def verify(client: Gitee, version: str, expected_size: int) -> bool:
    data, _ = client.read_manifest()
    ok = str(data.get('version')) == version
    log(f'  清单版本：{data.get("version")} {"✓" if ok else "✗ 期望 " + version}')
    url = str((data.get('patch') or {}).get('url') or '')
    log(f'  补丁地址：{url or "（缺）"}')
    if not url:
        return False
    try:
        request = urllib.request.Request(url, method='HEAD', headers={'User-Agent': 'kpl-publish/1.0'})
        with urllib.request.urlopen(request, timeout=60) as response:
            size = int(response.headers.get('Content-Length') or 0)
        same = size == expected_size
        log(f'  补丁可下载：HTTP {response.status} · {size:,} B '
            f'{"✓ 与本地一致" if same else f"✗ 本地 {expected_size:,} B"}')
        ok = ok and same
    except Exception as error:  # noqa: BLE001 - 校验失败要如实报出来
        log(f'  补丁下载校验失败：{type(error).__name__}: {error}')
        ok = False
    return ok


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='把当前版本同步到 Gitee 更新通道')
    parser.add_argument('--token', help='Gitee 私人令牌（默认读环境变量 GITEE_API）')
    parser.add_argument('--owner', default='Rainfun42')
    parser.add_argument('--repo', default='kpl-scrim-lab-app')
    parser.add_argument('--dist', default=str(ROOT / 'dist'), help='构建产物目录')
    parser.add_argument('--dry-run', action='store_true', help='只打印计划，不写远端')
    parser.add_argument('--skip-upload', action='store_true', help='不重传附件，只换清单并校验')
    args = parser.parse_args(argv)

    version = read_version()
    dist = Path(args.dist)
    manifest_path = dist / 'update.json'
    if not manifest_path.is_file():
        raise SystemExit(f'找不到 {manifest_path}，先跑 python scripts/make_release.py')
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    if str(manifest.get('version')) != version:
        raise SystemExit(f'清单版本 {manifest.get("version")} 与 version.py 的 {version} 不一致')

    gitee_manifest = build_gitee_manifest(manifest, version, args.owner, args.repo)
    patch_path = dist / f'patch-{version}.zip'
    if not patch_path.is_file():
        raise SystemExit(f'找不到增量包 {patch_path}')

    token = args.token or os.environ.get('GITEE_API') or ''
    log(f'版本：{version}')
    log(f'增量包：{patch_path.name}（{patch_path.stat().st_size / 1048576:.1f} MB）')
    log(f'补丁地址：{gitee_manifest["patch"]["url"]}')
    if not token:
        raise SystemExit('缺少 Gitee 令牌：设环境变量 GITEE_API，或用 --token 传入')
    if args.dry_run:
        log('（--dry-run：只打印计划，不写远端）')
        return 0

    client = Gitee(token, args.owner, args.repo)
    log('1) Release')
    release = client.ensure_release(version, manifest.get('releaseName') or version,
                                    changelog_body(version))
    if args.skip_upload:
        log('2) 跳过上传（--skip-upload）')
    else:
        log('2) 上传附件')
        for template in UPLOAD_NAMES:
            name = template.format(version=version)
            if name == 'update.json':
                # Release 里的这份也用 Gitee 清单，保持一致。
                temp = dist / '.update.gitee.tmp.json'
                temp.write_text(json.dumps(gitee_manifest, ensure_ascii=False, indent=2),
                                encoding='utf-8')
                try:
                    client.upload(release['id'], name, temp)
                finally:
                    temp.unlink(missing_ok=True)
                continue
            path = dist / name
            if path.is_file():
                client.upload(release['id'], name, path)
            else:
                log(f'  跳过 {name}：不存在')

    log('3) 仓库根清单')
    current, sha = client.read_manifest()
    if current == gitee_manifest:
        log('  清单已是目标内容，跳过提交')
    else:
        client.write_manifest(gitee_manifest, sha,
                              f'release({version}): 更新清单指向 v{version}（Gitee 通道）')
        log('  已提交新清单')

    log('4) 校验')
    ok = verify(client, version, patch_path.stat().st_size)
    log('')
    log('完成：Gitee 通道已指向 ' + version if ok else '警告：校验未全通过，请检查上面输出')
    return 0 if ok else 1


if __name__ == '__main__':
    raise SystemExit(main())
