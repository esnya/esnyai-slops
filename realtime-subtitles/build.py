"""Build the existing Duo 2 browser app without bundled sample audio or logs."""
from pathlib import Path
import argparse,base64,hashlib,json,mmap,re,shutil,tarfile,urllib.request
ROOT=Path(__file__).resolve().parent
LOCK=json.loads((ROOT/'assets.lock.json').read_text())
def sha(b):return hashlib.sha256(b).hexdigest()
def exact(data,spec):
 if len(data)!=spec['bytes'] or sha(data)!=spec['sha256']:raise ValueError('Asset identity mismatch')
 return data
def download(url,dest,check):
 if dest.is_file():
  if not check(dest.read_bytes()):raise ValueError('Existing cache hash differs: '+dest.name)
  return dest
 temp=dest.with_suffix(dest.suffix+'.part')
 if temp.exists():raise ValueError('Incomplete cache exists: '+temp.name)
 try:
  with urllib.request.urlopen(url,timeout=120) as r,temp.open('xb') as out:shutil.copyfileobj(r,out,length=1024*1024)
  if not check(temp.read_bytes()):raise ValueError('Download integrity mismatch: '+dest.name)
  temp.replace(dest)
 finally:
  if temp.exists():temp.unlink()
 return dest
def contained(root,name):
 p=(root/name).resolve()
 if not p.is_relative_to(root.resolve()):raise ValueError('Unsafe cache/output path')
 return p
def package_asset(spec,cache):
 pkg=LOCK['packages'][spec['package']]
 h=pkg['integrity'];assert h.startswith('sha512-')
 digest=base64.b64decode(h[7:],validate=True)
 f=download(pkg['resolved'],contained(cache,spec['package']+'-'+pkg['version']+'.tgz'),lambda b:hashlib.sha512(b).digest()==digest)
 with tarfile.open(f,'r:gz') as t:
  for m in t:
   if m.isfile() and m.size==spec['bytes']:
    stream=t.extractfile(m);data=stream.read() if stream else b''
    if sha(data)==spec['sha256']:return data
 raise ValueError('Exact runtime file absent in pinned package '+spec['package']+'; do not substitute a new build')
def ref_asset(ref,mapped,key,spec):
 name=key.split(':')[-1]
 needle=('<script type="application/octet-stream" id="bin-'+name+'">').encode()
 start=mapped.find(needle);assert start>=0
 start+=len(needle);end=mapped.find(b'</script>',start);assert end>=0
 return exact(base64.b64decode(mapped[start:end],validate=True),spec)
def asset(key,cache,mapped=None):
 spec=LOCK['assets'][key]
 if 'source' in spec:data=(ROOT/spec['source']).read_bytes()
 elif 'sourceParts' in spec:data=b''.join((ROOT/x).read_bytes() for x in spec['sourceParts'])
 elif mapped is not None:return ref_asset(None,mapped,key,spec)
 elif 'url' in spec:
  dest=contained(cache,key+'.bin')
  data=download(spec['url'],dest,lambda b:len(b)==spec['bytes'] and sha(b)==spec['sha256']).read_bytes()
 else:data=package_asset(spec,cache)
 return exact(data,spec)
def build_mode(mode,out,cache,refdir):
 reference=LOCK['references'][mode];mapping=None;fh=None
 if refdir:
  fh=(refdir/reference['file']).open('rb')
  if hashlib.file_digest(fh,'sha256').hexdigest()!=reference['sha256']:raise ValueError('Exact existing Duo 2 reference hash mismatch')
  mapping=mmap.mmap(fh.fileno(),0,access=mmap.ACCESS_READ)
 path=out/(mode+'.html')
 try:
  with path.open('xb') as f:
   f.write((ROOT/f'src/{mode}/index.html').read_bytes())
   for key in LOCK['modes'][mode]:
    name=key.split(':')[-1]
    assert name!='sample.wav'
    data=asset(key,cache,mapping)
    f.write(('<script type="application/octet-stream" id="bin-'+name+'">').encode())
    f.write(base64.b64encode(data));f.write(b'</script>');del data
   f.write(b'<script type=module>')
   f.write((ROOT/f'src/{mode}/app.mjs').read_bytes())
   f.write(b'</script></html>\n')
 finally:
  if mapping is not None:mapping.close()
  if fh is not None:fh.close()
 return path
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--mode',choices=['english','hybrid','both'],default='both');p.add_argument('--out',type=Path,default=ROOT/'dist');p.add_argument('--cache',type=Path,default=ROOT/'cache');p.add_argument('--reference-dir',type=Path,help='Private existing exact Duo 2 HTML for offline reproducibility check only; public build needs no reference');a=p.parse_args()
 out=a.out.resolve();cache=a.cache.resolve();out.mkdir(parents=True,exist_ok=False);cache.mkdir(parents=True,exist_ok=True)
 modes=list(LOCK['modes']) if a.mode=='both' else [a.mode]
 for mode in modes:
  path=build_mode(mode,out,cache,a.reference_dir);print(path.name,path.stat().st_size)
 links=''.join(f'<p><a href="{x}.html">'+('英語 → 日本語' if x=='english' else '英日混合 → 日本語')+'</a></p>' for x in modes)
 (out/'index.html').write_text('<!doctype html><html lang=ja><meta charset=utf-8><meta name=viewport content="width=device-width"><title>そら字幕</title><h1>そら字幕</h1>'+links+'<p><a href="THIRD_PARTY.md">ライセンス</a></p></html>',encoding='utf-8')
 shutil.copyfile(ROOT/'THIRD_PARTY.md',out/'THIRD_PARTY.md');shutil.copyfile(ROOT/'LICENSE',out/'LICENSE');shutil.copytree(ROOT/'notices',out/'notices')
if __name__=='__main__':main()
