"""No network/model assets. Exercise Pages output and assert exactly the deployment boundary."""
from pathlib import Path
import hashlib
import json
import tempfile
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build import LOCK
from build_pages import build

with tempfile.TemporaryDirectory() as temp:
    out = Path(temp) / 'out'
    seen = set()
    def fixture(key, cache):
        assert 'url' not in LOCK['assets'][key], 'would redistribute a model'
        assert key not in seen
        seen.add(key)
        return key.encode()
    build(out, Path(temp), fixture)
    assert (out / 'index.html').is_file()
    keys = {key for mode in LOCK['modes'].values() for key in mode}
    expected = {key for key in keys if 'url' not in LOCK['assets'][key]}
    assert seen == expected
    assert len(list((out / 'runtime').glob('*.bin'))) == len(expected)
    for mode, entries in LOCK['modes'].items():
        manifest = json.loads((out / mode / 'assets.json').read_text(encoding="utf-8"))
        assert len(manifest) == len(entries)
        for key in entries:
            spec = LOCK['assets'][key]
            item = manifest[key.split(':')[-1]]
            assert item['bytes'] == spec['bytes'] and item['sha256'] == spec['sha256']
            assert item['model'] == ('url' in spec)
            if item['model']:
                assert item['url'] == spec['url'] and item['url'].startswith('https://')
            else:
                assert (out / mode / item['url']).read_bytes() == key.encode()
        html = (out / mode / 'index.html').read_text(encoding="utf-8")
        assert 'src="../prepare.mjs"' in html and 'href="../THIRD_PARTY.md"' in html
        assert 'type="application/octet-stream"' not in html and '<audio' not in html
        assert (out / mode / 'app.mjs').is_file()
    assert (out / 'THIRD_PARTY.md').is_file() and (out / 'notices').is_dir()
    assert list(out.rglob('*.gguf')) == [] and list(out.rglob('*.onnx')) == []
    assert not list(out.rglob('*.wav'))
    print('Pages deploy boundary PASS:', len(expected), 'runtime keys; no model bytes or recordings')
