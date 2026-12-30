"""Build the static Pages app. No model, recordings or local data are copied."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil

from setup import install, root

# Explicit list: do not copy site/models, local overrides or ignored files.
STATIC = """NOTICE.txt model-files.js model-download.js vosk-archive.js page-loader.js pages.css
isolation.js avatar-raster-v4.js avatar.js capture.js cast-v4.json cast.json
dialogue.js display.js flow.js functions.js index.html input.js
local.js main.js profiles-v4.js prompt.js raster-cast-v4.mjs reading.js
speech-number.js speech-plan.js speech-queue.js style.css talker.js tape.js
tools.json vap.js voice.js voices.js""".split()
CPU={
 'engine.js':'1262986325d3aeffbb298881ab51360ab13251261a1edf766628fcaf50613a65',
 'wllama.wasm':'52a8dbbdeb017645c48811491419c00fd24fc6dbee510036b3f16cdc024cf9fb'
}

# Distribute the same hash-verified runtime as the reviewed browser build.
DEFAULT_CPU=root/'cpu-runtime/lib'

def build(out,cpu=DEFAULT_CPU):
    out.mkdir(parents=True, exist_ok=False)
    for name in STATIC:
        shutil.copyfile(root / 'site' / name, out / name)
    index=out / 'index.html'
    html=index.read_text('utf-8')
    assert html.count('<body>') == 1
    mode='patched' if cpu else 'stock'
    print('Talkbot CPU runtime:',mode)
    section=(root/'site/models.html').read_text('utf-8')
    markup=f'<link rel="stylesheet" href="./pages.css">\n<body data-model-source="files" data-runtime="{mode}">\n{section}'
    index.write_text(html.replace('<body>',markup,1),encoding='utf-8')
    # Hold the JS graph until isolation is decided, before any file picker opens.
    entry='<script type="module" src="./main.js"></script>'
    assert html.count(entry)==1
    bootstrap=(root/'site/startup.js').read_text('utf-8')
    index.write_bytes(index.read_text('utf-8').replace(entry, '<script type="module">'+bootstrap+'</script>').encode())
    install(out)
    if cpu:
        for name,digest in CPU.items():
            data=(cpu/name).read_bytes()
            if hashlib.sha256(data).hexdigest()!=digest:
                raise ValueError('unexpected CPU runtime '+name)
            (out/'lib'/name).write_bytes(data)
        shutil.copytree(root/'cpu-runtime/licenses',out/'licenses/cpu-runtime')
    # Updating any runtime file also updates the service worker. No model or user data.
    worker=out/'isolation.js'
    assets={p.relative_to(out).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(out.rglob('*')) if p.is_file() and p!=worker
            and p.suffix in ('.js','.mjs','.wasm','.html','.css','.json')}
    worker.write_bytes(('const assets='+json.dumps(assets,sort_keys=True)+'\n').encode()+worker.read_bytes())
    for name in ('LICENSE', 'NOTICE.md'):
        shutil.copyfile(root / name, out / name)
    shutil.copytree(root / 'licenses', out / 'licenses',dirs_exist_ok=True)

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,required=True)
    runtime=parser.add_mutually_exclusive_group()
    runtime.add_argument('--cpu-runtime',type=Path,default=os.environ.get('TALKBOT_CPU_RUNTIME') or DEFAULT_CPU,help='Verified CPU engine.js and wllama.wasm directory')
    runtime.add_argument('--stock',action='store_true',help='Use npm wllama without idle prefix prefill')
    args=parser.parse_args()
    build(args.out.resolve(),None if args.stock else args.cpu_runtime)
