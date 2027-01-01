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
tools.json vap.js voice.js voices.js revision-role-decoder.js replay.js replay-template.mjs
chibi-asr.js chibi-asr-worker.js asr-v2/relaxed/chibi_asr_v2.js asr-v2/relaxed/chibi_asr_v2_bg.wasm
asr-v2/simd/chibi_asr_v2.js asr-v2/simd/chibi_asr_v2_bg.wasm""".split()
CPU={
 'engine.js':'1262986325d3aeffbb298881ab51360ab13251261a1edf766628fcaf50613a65',
 'wllama.wasm':'52a8dbbdeb017645c48811491419c00fd24fc6dbee510036b3f16cdc024cf9fb'
}

# Distribute the same hash-verified runtime as the reviewed browser build.
DEFAULT_CPU=root/'cpu-runtime/lib'
REVISION_CPU={
 'engine.js':'e1c320d5ffbdaa846bcd4a6ca7668f0ae305a6c8b1d9b07acd092c2abc130615',
 'wllama.wasm':'ba7f2ee116003630d573c46e9fbd3b4e0af0b9f91ba0ca717c37a9a642340d97'
}
CHIBI_V2={
 'asr-v2/relaxed/chibi_asr_v2.js':'9d0200244be969e409bcb86026f0bcb9fd4a6c58a03d28754d4df22a336b7c21',
 'asr-v2/relaxed/chibi_asr_v2_bg.wasm':'520d86293155f4a9b36d6284302f16dc8bcca523eb46473eaac4d039987029cc',
 'asr-v2/simd/chibi_asr_v2.js':'69a23035d2bee43a668875c78647217dbe471a8dd4e99a32f45a56f3a10ae0cf',
 'asr-v2/simd/chibi_asr_v2_bg.wasm':'53891092ecf05b0b8bfc04e722ac887d4634020469ca40ab5f983557eed28637'
}

def build(out,cpu=DEFAULT_CPU):
    out.mkdir(parents=True, exist_ok=False)
    for name in STATIC:
        dst=out/name;dst.parent.mkdir(parents=True,exist_ok=True)
        source=root/'site'/name
        if name in CHIBI_V2 and hashlib.sha256(source.read_bytes()).hexdigest()!=CHIBI_V2[name]:
            raise ValueError('unexpected Chibi ASR v2 runtime '+name)
        shutil.copyfile(source,dst)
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
        revision=out/'lib/revision';revision.mkdir()
        for name,digest in REVISION_CPU.items():
            data=(root/'cpu-runtime/revision-lib'/name).read_bytes()
            if hashlib.sha256(data).hexdigest()!=digest:raise ValueError('unexpected revision CPU runtime '+name)
            (revision/name).write_bytes(data)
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
