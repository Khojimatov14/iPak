#!/usr/bin/env python3
"""Bind verified artifacts to immutable versioned GitHub Release URLs before signing."""
import argparse, datetime, hashlib, json, pathlib, re

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--dir',type=pathlib.Path,default=pathlib.Path('dist'))
    ap.add_argument('--repo',default='Khojimatov14/iPak')
    ap.add_argument('--tag',required=True)
    ap.add_argument('--sequence',type=int,required=True)
    args=ap.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+',args.repo) or not re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?',args.tag):
        ap.error('expected OWNER/REPO and a version tag such as v0.3.0-dev.1')
    path=args.dir/'catalog.json';catalog=json.loads(path.read_text())
    if args.sequence<=catalog['sequence']:
        ap.error('release sequence must exceed the build catalog sequence')
    for package in catalog['packages']:
        for artifact in package['artifacts']:
            filename=artifact['filename']
            if pathlib.Path(filename).name!=filename:
                raise RuntimeError('unsafe artifact filename')
            if hashlib.sha256((args.dir/filename).read_bytes()).hexdigest()!=artifact['sha256']:
                raise RuntimeError('artifact digest mismatch: '+filename)
            artifact['url']='https://github.com/'+args.repo+'/releases/download/'+args.tag+'/'+filename
    catalog['sequence']=args.sequence
    catalog['expires']=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=30)).isoformat().replace('+00:00','Z')
    (args.dir/'catalog.json.sig').unlink(missing_ok=True)
    path.write_text(json.dumps(catalog,indent=2)+'\n')
    print('Release URLs prepared; catalog must now be signed.')
if __name__=='__main__':main()
