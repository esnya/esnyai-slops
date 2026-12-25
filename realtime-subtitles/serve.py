"""Local static serving only. Browser performs speech recognition/translation."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import argparse
class Local(SimpleHTTPRequestHandler):
 def end_headers(self):
  self.send_header('Cross-Origin-Opener-Policy','same-origin')
  self.send_header('Cross-Origin-Embedder-Policy','require-corp')
  self.send_header('Cache-Control','private, no-cache')
  super().end_headers()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--port',type=int,default=8795);p.add_argument('--dir',type=Path,default=Path(__file__).resolve().parent/'dist');a=p.parse_args()
 assert (a.dir/'index.html').is_file(),'Run build.py first.'
 print('http://127.0.0.1:'+str(a.port)+'/',flush=True)
 ThreadingHTTPServer(('127.0.0.1',a.port),partial(Local,directory=str(a.dir))).serve_forever()
