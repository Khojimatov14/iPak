#!/usr/bin/env python3
"""Create six audited, pinned iPak packages. Run on macOS with Xcode CLT; no brew needed."""
import concurrent.futures
import argparse, datetime, gzip, hashlib, io, json, os, pathlib, re, shutil, subprocess, tarfile, tempfile, urllib.request
ROOT = pathlib.Path(__file__).resolve().parents[1]
LOCK = json.loads((ROOT / 'recipes/sources.lock.json').read_text())
DEPENDENCIES = json.loads((ROOT / 'recipes/ripgrep-dependencies.lock.json').read_text())
LOCK.update(DEPENDENCIES)
SOURCES = ['color.c','file.c','filter.c','hash.c','html.c','info.c','json.c','list.c','tree.c','unix.c','util.c','xml.c','strverscmp.c']

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def obtain(name, cache):
    p = cache / name
    entry = LOCK[name]
    if not p.exists() or sha(p) != entry['sha256']:
        tmp = p.with_suffix('.download')
        req = urllib.request.Request(entry['url'], headers={'User-Agent': 'iPak-package-builder'})
        with urllib.request.urlopen(req, timeout=120) as response, tmp.open('wb') as out:
            shutil.copyfileobj(response, out)
        if sha(tmp) != entry['sha256']:
            tmp.unlink()
            raise RuntimeError('Upstream SHA-256 mismatch: ' + name)
        tmp.replace(p)
    return p

def member(archive, suffix):
    with tarfile.open(archive) as t:
        matches = [m for m in t.getmembers() if m.isfile() and m.name.endswith('/' + suffix)]
        matches.sort(key=lambda m: (m.name.count('/'), m.name))
        if not matches or (len(matches)>1 and matches[0].name.count('/')==matches[1].name.count('/')):
            raise RuntimeError('Missing/ambiguous member: ' + suffix)
        return t.extractfile(matches[0]).read()

def put(root, name, data, executable=False):
    p = root / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)
    p.chmod(0o755 if executable else 0o644)

def pack(root, dest):
    # Fixed metadata and gzip timestamp. Identical input bytes produce identical archives.
    with dest.open('wb') as out, gzip.GzipFile(filename='', mode='wb', fileobj=out, mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode='w', format=tarfile.USTAR_FORMAT) as t:
            for p in sorted(root.rglob('*')):
                if not p.is_file():
                    continue
                b = p.read_bytes()
                info = tarfile.TarInfo(p.relative_to(root).as_posix())
                info.size = len(b)
                info.mode = 0o755 if p.stat().st_mode & 0o111 else 0o644
                info.mtime = 0
                t.addfile(info, io.BytesIO(b))

def audit(binary, arch):
    actual = subprocess.check_output(['lipo', '-archs', str(binary)], text=True).strip()
    expected = 'x86_64' if arch == 'amd64' else 'arm64'
    if actual != expected:
        raise RuntimeError('Unexpected architecture: ' + actual)
    deps = subprocess.check_output(['otool', '-L', str(binary)], text=True)
    for line in deps.splitlines()[1:]:
        lib = line.strip().split(' (')[0]
        if not lib.startswith(('/usr/lib/', '/System/Library/')):
            raise RuntimeError('Non-system dependency: ' + lib)
    loads = subprocess.check_output(['otool', '-l', str(binary)], text=True)
    # Only version lines in LC_VERSION_MIN_MACOSX / LC_BUILD_VERSION are relevant.
    minimum = '15.0'
    for block in loads.split('Load command '):
        if 'LC_BUILD_VERSION' in block or 'LC_VERSION_MIN_MACOSX' in block:
            m = re.search(r'^\s*(?:minos|version) (\d+\.\d+(?:\.\d+)?)\s*$', block, re.M)
            if m and tuple(map(int, m.group(1).split('.'))) > tuple(map(int, minimum.split('.'))):
                minimum = m.group(1)
    subprocess.run(['codesign', '--verify', '--strict', str(binary)], check=True, capture_output=True)
    return minimum, '\n'.join(deps.splitlines()[1:])

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', type=pathlib.Path, default=ROOT / 'build/downloads')
    ap.add_argument('--out', type=pathlib.Path, default=ROOT / 'dist')
    ap.add_argument('--sequence', type=int, required=True)
    args = ap.parse_args()
    if args.sequence < 1:
        ap.error('sequence must be positive and increase for each catalog publication')
    args.cache.mkdir(parents=True, exist_ok=True)
    args.out.mkdir(parents=True, exist_ok=True)
    existing = args.out/'catalog.json'
    if existing.exists() and json.loads(existing.read_text())['sequence'] >= args.sequence:
        ap.error('sequence must be greater than the existing output catalog sequence')
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        src = dict(pool.map(lambda name: (name, obtain(name, args.cache)), LOCK))
    dependency_notices = {}
    for name in DEPENDENCIES:
        with tarfile.open(src[name]) as t:
            for m in t:
                basename = pathlib.PurePosixPath(m.name).name.upper()
                if m.isfile() and basename.startswith(('LICEN', 'COPYING', 'NOTICE', 'UNLICENSE')):
                    dependency_notices[m.name] = t.extractfile(m).read()
    with tarfile.open(src['rg-source.tar.gz']) as t:
        for m in t:
            basename = pathlib.PurePosixPath(m.name).name.upper()
            if m.isfile() and basename.startswith(('LICEN', 'COPYING', 'NOTICE', 'UNLICENSE')):
                dependency_notices[m.name] = t.extractfile(m).read()
    catalog = {'schema_version': 1, 'sequence': args.sequence,
               'expires': (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=30)).isoformat().replace('+00:00','Z'), 'packages': []}
    with tempfile.TemporaryDirectory(prefix='ipak-build-') as tmp:
        work = pathlib.Path(tmp)
        output = work/'output'
        output.mkdir()
        tree = work / 'tree-source'
        tree.mkdir()
        with tarfile.open(src['tree-source.tar.gz']) as t:
            for m in t.getmembers():
                parts = pathlib.PurePosixPath(m.name).parts
                if not parts or '..' in parts or m.name.startswith('/') or not (m.isfile() or m.isdir()):
                    raise RuntimeError('Unsafe source archive')
                t.extract(m, tree)
        tree = next(tree.iterdir())
        for name, version, command, license_id, summary in [
            ('jq','1.8.2','jq','MIT','Command-line JSON processor'),
            ('ripgrep','16.0.0','rg','MIT OR Unlicense','Recursive regex search'),
            ('tree','2.3.2','tree','GPL-2.0-or-later','Directory tree listing')]:
            package = {'name':name,'version':version,'summary':summary,'license':license_id,'dependencies':[], 'commands':[command], 'artifacts':[]}
            for arch in ['amd64','arm64']:
                stage = work / (name + '-' + arch)
                stage.mkdir()
                build_command = None
                if name == 'jq':
                    put(stage,'bin/jq',src['jq-'+arch].read_bytes(),True)
                    # Match jq's top-level license explicitly; the archive also contains Oniguruma COPYING.
                    with tarfile.open(src['jq-source.tar.gz']) as t:
                        for original,target in [('jq-1.8.2/COPYING','COPYING'),('jq-1.8.2/vendor/oniguruma/COPYING','oniguruma-COPYING')]:
                            put(stage,'share/licenses/jq/'+target,t.extractfile(original).read())
                    used = ['jq-'+arch,'jq-source.tar.gz']
                elif name == 'ripgrep':
                    archive = src['rg-'+arch+'.tar.gz']
                    put(stage,'bin/rg',member(archive,'rg'),True)
                    for license_file in ['COPYING','LICENSE-MIT','UNLICENSE']:
                        put(stage,'share/licenses/ripgrep/'+license_file,member(archive,license_file))
                    put(stage,'share/man/man1/rg.1',member(archive,'doc/rg.1'))
                    for dep_path, notice in dependency_notices.items():
                        put(stage, 'share/licenses/ripgrep/dependencies/' + dep_path, notice)
                    put(stage,'share/sources/ripgrep-Cargo.lock',member(src['rg-source.tar.gz'],'Cargo.lock'))
                    used = ['rg-'+arch+'.tar.gz','rg-source.tar.gz'] + list(DEPENDENCIES)
                else:
                    target = stage / 'bin/tree'
                    target.parent.mkdir()
                    build_command = ['clang','-arch','x86_64' if arch=='amd64' else 'arm64','-mmacosx-version-min=15.0','-O2','-std=c11','-D_LARGEFILE_SOURCE','-D_FILE_OFFSET_BITS=64','-o',str(target)] + SOURCES
                    subprocess.run(build_command,cwd=tree,check=True)
                    subprocess.run(['codesign','--force','--sign','-',str(target)],check=True,capture_output=True)
                    put(stage,'share/licenses/tree/LICENSE',(tree/'LICENSE').read_bytes())
                    put(stage,'share/man/man1/tree.1',(tree/'doc/tree.1').read_bytes())
                    # Full corresponding source and build instructions accompany every GPL binary.
                    put(stage,'share/sources/tree-2.3.2.tar.gz',src['tree-source.tar.gz'].read_bytes())
                    put(stage,'share/sources/BUILD.txt',('Unpack source; in tree-2.3.2 run:\n'+' '.join(build_command[:build_command.index('-o')]+['-o','tree']+SOURCES)+'\nNo source modifications. Requires Apple Xcode Command Line Tools.\n').encode())
                    used = ['tree-source.tar.gz']
                # Local ad-hoc signing is required by ARM macOS; this is not Apple notarization.
                subprocess.run(['codesign','--force','--sign','-','--timestamp=none',str(stage/'bin'/command)],check=True,capture_output=True)
                minimum, deps = audit(stage/'bin'/command,arch)
                provenance = {'package':name,'version':version,'arch':arch,'min_macos':minimum,'inputs':{key:LOCK[key] for key in used},'method':'cross-compiled source' if name=='tree' else 'repacked official upstream release', 'system_dependencies':deps,'build_command':([x if x != str(stage/'bin/tree') else 'bin/tree' for x in build_command] if build_command else None),'codesign':'local ad-hoc, timestamp disabled; not notarized'}
                put(stage,'share/ipak/provenance.json',(json.dumps(provenance,indent=2)+'\n').encode())
                filename = name+'-'+version+'-darwin-'+arch+'.tar.gz'
                dest = output/filename
                pack(stage,dest)
                package['artifacts'].append({'os':'darwin','arch':arch,'min_macos':minimum,'filename':filename,'url':'','sha256':sha(dest)})
                print(filename,sha(dest),flush=True)
            catalog['packages'].append(package)
        # Publish only after all six artifacts were successfully audited. Metadata is last.
        (args.out/'catalog.json.sig').unlink(missing_ok=True)
        for artifact in output.iterdir():
            temporary = args.out/(artifact.name+'.tmp')
            shutil.copyfile(artifact,temporary)
            temporary.replace(args.out/artifact.name)
    (args.out/'catalog.json').write_text(json.dumps(catalog,indent=2)+'\n')
    print('Unsigned catalog ready. Sign it using ipak-sign and an explicitly trusted development/release key.')

if __name__ == '__main__':
    main()
