"""仓库里不允许出现 UTF-8 BOM。

BOM 本身在 Python 运行时会被忽略，但会让 `ast.parse`、部分解析器与打包检查
直接报 `invalid non-printable character U+FEFF`（3.5.14 之后的一次提交就是这么
把 test_release_manifest 弄红的）。Windows 上用 PowerShell 的
`Set-Content -Encoding UTF8` 写文件会静默加上 BOM，所以这里做一道闸门。
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP_DIRS = {'.git', '.agents', 'node_modules', '__pycache__', '.pytest_cache',
             'test-results', 'dist', '.tmp_shots', '_shots', '.archive',
             'replay_codec', 'LICENSES'}
SUFFIXES = {'.py', '.js', '.css', '.html', '.md', '.json', '.txt', '.bat', '.vbs', '.yml', '.yaml'}
BOM = b'\xef\xbb\xbf'


def _candidates():
    for path in ROOT.rglob('*'):
        if not path.is_file() or path.suffix.lower() not in SUFFIXES:
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts):
            continue
        yield path


def test_no_utf8_bom_in_sources():
    offenders = []
    for path in _candidates():
        try:
            if path.read_bytes()[:3] == BOM:
                offenders.append(path.relative_to(ROOT).as_posix())
        except OSError:
            continue
    assert not offenders, (
        '这些文件带 UTF-8 BOM，会导致 ast.parse 等工具报错：'
        + '、'.join(sorted(offenders))
    )
