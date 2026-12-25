"""Fetch only the three pinned browser runtime packages; do not install or run package scripts."""
import base64, hashlib, io, json, tarfile
from pathlib import Path, PurePosixPath
from urllib.request import Request, urlopen

root=Path(__file__).resolve().parent
site=root/'site'
def fetch_locked(info):
    name,version=info['name'],info['version']
    url=f"https://registry.npmjs.org/{name}/-/{name.rsplit('/',1)[-1]}-{version}.tgz"
    with urlopen(Request(url,headers={'User-Agent':'full-duplex-talkbot-runtime-setup'}),timeout=60) as response:
        data=response.read(32*1024*1024+1)
    if len(data)>32*1024*1024 or 'sha512-'+base64.b64encode(hashlib.sha512(data).digest()).decode()!=info['integrity']:
        raise ValueError(f'{name}: package integrity mismatch')
    return tarfile.open(fileobj=io.BytesIO(data),mode='r:gz')
def put(tar,src,dst):
    p=PurePosixPath(dst)
    if p.is_absolute() or '..' in p.parts: raise ValueError(dst)
    member=tar.getmember('package/'+src)
    if not member.isfile(): raise ValueError(src)
    path=site/p
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(tar.extractfile(member).read())
def main():
    lock=json.loads((root/'runtime-lock.json').read_text())
    for pkg in lock:
        with fetch_locked(pkg) as tar:
            name=pkg['name']
            if name=='@wllama/wllama':
                put(tar,'esm/index.min.js','lib/engine.js')
                put(tar,'esm/wasm/wllama.wasm','lib/wllama.wasm')
                put(tar,'LICENCE','lib/wllama-LICENCE.txt')
            elif name=='vosk-browser':
                put(tar,'dist/vosk.js','lib/vosk.js')
            elif name=='chibi-runtime':
                for m in tar:
                    if not m.isfile(): continue
                    key=m.name.removeprefix('package/')
                    if (key.startswith(('js/','dist/tts/web/','dist/yomi/web/')) and key.endswith(('.js','.mjs','.wasm'))) or key=='LICENSE':
                        put(tar,key,'lib/chibi/'+key)
            else: raise ValueError(name)
            print(name,pkg['version'],'OK')
    print('Runtime ready. Place the model files listed in README.md into site/models/.')
if __name__=='__main__': main()
