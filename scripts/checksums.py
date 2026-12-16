#!/usr/bin/env python3
"""Write checksums for the explicit public release assets (never private keys)."""
import argparse,hashlib,json,pathlib

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--dir',type=pathlib.Path,default=pathlib.Path('dist'));args=ap.parse_args()
    catalog=json.loads((args.dir/'catalog.json').read_text())
    names={'catalog.json','catalog.json.sig','public.key','PREVIEW.md','ipak-darwin-amd64','ipak-darwin-arm64'}
    for p in catalog['packages']:names.update(a['filename'] for a in p['artifacts'])
    lines=[]
    for name in sorted(names):
        if pathlib.Path(name).name!=name:raise RuntimeError('unsafe filename')
        lines.append(hashlib.sha256((args.dir/name).read_bytes()).hexdigest()+'  '+name+'\n')
    (args.dir/'SHA256SUMS').write_text(''.join(lines))
if __name__=='__main__':main()
