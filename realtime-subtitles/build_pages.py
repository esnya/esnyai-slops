"""Build a Pages app with pinned browser runtimes, but NO model data."""
from pathlib import Path
import argparse
import json
import shutil
import tempfile
from build import ROOT, LOCK, asset

def build(out, cache, runtime_asset=asset):
    out = out.resolve()
    if out.exists():
        raise FileExistsError(out)
    out.mkdir(parents=True)
    runtime = out / 'runtime'
    runtime.mkdir()
    (out / '.nojekyll').touch()
    # URL assets are fetched only by the end user's browser. Never bundle them.
    keys = set(key for entries in LOCK['modes'].values() for key in entries)
    for key in sorted(keys):
        spec = LOCK['assets'][key]
        if 'url' not in spec:
            (runtime / (key.replace(':', '-') + '.bin')).write_bytes(runtime_asset(key, cache))
    for mode, entries in LOCK['modes'].items():
        path = out / mode
        path.mkdir()
        manifest = {}
        for key in entries:
            spec = LOCK['assets'][key]
            name = key.split(':')[-1]
            if name in manifest:
                raise ValueError(f'duplicate asset: {name}')
            manifest[name] = {
                'bytes': spec['bytes'], 'sha256': spec['sha256'],
                **({'url': spec['url'], 'model': True} if 'url' in spec else
                   {'url': '../runtime/' + key.replace(':', '-') + '.bin', 'model': False})
            }
        (path / 'assets.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
        html = (ROOT / 'src' / mode / 'index.html').read_text(encoding='utf-8')
        html = html.replace('href="THIRD_PARTY.md"', 'href="../THIRD_PARTY.md"')
        html += '\n<script type="module" src="../prepare.mjs"></script>\n</html>\n'
        (path / 'index.html').write_text(html, encoding='utf-8')
        shutil.copyfile(ROOT / 'src' / mode / 'app.mjs', path / 'app.mjs')
    shutil.copyfile(ROOT / 'src/pages/prepare.mjs', out / 'prepare.mjs')
    shutil.copyfile(ROOT / 'src/pages/index.html', out / 'index.html')
    for name in ('THIRD_PARTY.md', 'LICENSE'):
        shutil.copyfile(ROOT / name, out / name)
    shutil.copytree(ROOT / 'notices', out / 'notices')
    # Corresponding authored/modified runtime source for MPL distribution, no weights.
    shutil.copytree(ROOT / 'src', out / 'source')

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--cache', type=Path)
    args = p.parse_args()
    if args.cache:
        args.cache.mkdir(parents=True, exist_ok=True)
        build(args.out, args.cache.resolve())
    else:
        with tempfile.TemporaryDirectory(prefix='sora-pages-') as temp:
            build(args.out, Path(temp))

if __name__ == '__main__':
    main()
