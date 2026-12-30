"""Build the static Pages app. No model, recordings or local data are copied."""
import argparse
from pathlib import Path
import shutil

from setup import install, root

# Explicit list: do not copy site/models, local overrides or ignored files.
STATIC = """NOTICE.txt anchors.js avatar.js avatar-raster-v4.js raster-cast-v4.mjs profiles-v4.js capture.js cast.json context.js
decision.js engine.js index.html jobs.js listener.js main.js model-files.js model-download.js vosk-archive.js
reading.js readings.json recognition.js style.css tape.js voice.js""".split()

def build(out):
    out.mkdir(parents=True, exist_ok=False)
    for name in STATIC:
        shutil.copyfile(root / 'site' / name, out / name)
    index=out / 'index.html'
    html=index.read_text('utf-8')
    assert html.count('<body>') == 1
    index.write_text(html.replace('<body>', '<body data-model-source="files">', 1), encoding='utf-8')
    install(out)
    for name in ('LICENSE', 'NOTICE.md'):
        shutil.copyfile(root / name, out / name)
    shutil.copytree(root / 'licenses', out / 'licenses')

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,required=True)
    build(parser.parse_args().out.resolve())
