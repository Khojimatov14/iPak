#!/usr/bin/env python3
"""Install an already-built iPak CLI and explicitly trusted local bundle for this user."""
import argparse, hashlib, json, os, pathlib, re, shlex, subprocess, tempfile
ROOT = pathlib.Path(__file__).resolve().parents[1]
START, END = '# >>> iPak >>>', '# <<< iPak <<<'

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def atomic_write(path, data, mode):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix='.ipak-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(data);f.flush();os.fsync(f.fileno())
        os.chmod(name, mode)
        os.replace(name, path)
    finally:
        if os.path.exists(name):os.unlink(name)

def main():
    home = pathlib.Path.home()
    ap = argparse.ArgumentParser()
    ap.add_argument('--cli', type=pathlib.Path, default=ROOT/'bin/ipak')
    ap.add_argument('--key', type=pathlib.Path, required=True, help='Explicitly trusted public key; use the known dev key only for this preview')
    ap.add_argument('--catalog', type=pathlib.Path, default=ROOT/'dist/catalog.json')
    ap.add_argument('--bundle', type=pathlib.Path, default=ROOT/'dist')
    ap.add_argument('--online', action='store_true', help='Use signed HTTPS artifact URLs instead of copying a local bundle')
    ap.add_argument('--root', type=pathlib.Path, default=home/'.local/share/ipak')
    ap.add_argument('--bin-dir', type=pathlib.Path, default=home/'.local/bin')
    ap.add_argument('--shell-file', type=pathlib.Path, default=home/'.zshrc')
    args = ap.parse_args()
    cli, key, catalog, bundle, root, bin_dir, shell = [p.absolute() for p in [args.cli,args.key,args.catalog,args.bundle,args.root,args.bin_dir,args.shell_file]]
    config_path = pathlib.Path(os.environ.get('IPAK_CONFIG', str(home/'.config/ipak/config.json'))).absolute()
    receipt = config_path.parent/'installation.json'
    target = bin_dir/'ipak'
    record = json.loads(receipt.read_text()) if receipt.exists() else {}
    new_digest = digest(cli)
    if target.is_symlink():
        raise RuntimeError('Refusing to replace an existing ipak symlink: '+str(target))
    if target.exists() and digest(target) != new_digest:
        if record.get('binary_sha256') != digest(target) or record.get('binary_path') != str(target):
            raise RuntimeError('Existing ipak is not managed by this installer: '+str(target))
    original = shell.read_text() if shell.exists() else ''
    if (START in original) != (END in original) or original.count(START)>1 or original.count(END)>1:
        raise RuntimeError('Incomplete/duplicate iPak PATH block; shell file was not modified')
    block = START+'\nexport PATH='+shlex.quote(str(bin_dir))+':'+shlex.quote(str(root/'bin'))+':"$PATH"\n'+END
    if START in original:
        updated = re.sub(re.escape(START)+r'.*?'+re.escape(END),lambda _:block,original,flags=re.S)
    else:
        updated = original + ('\n' if original and not original.endswith('\n') else '') + '\n' + block + '\n'
    # Setup verifies signatures/hashes and copies all artifacts before saving defaults.
    setup=[str(cli),'setup','--root',str(root),'--catalog',str(catalog),'--key',str(key)]
    if not args.online:setup.extend(['--bundle',str(bundle)])
    subprocess.run(setup,check=True)
    atomic_write(target,cli.read_bytes(),0o755)
    atomic_write(receipt,(json.dumps({'binary_path':str(target),'binary_sha256':new_digest},indent=2)+'\n').encode(),0o600)
    if updated!=original:
        mode=(shell.stat().st_mode & 0o777) if shell.exists() else 0o644
        # Save the previous contents in iPak's config directory, then touch only
        # the explicitly selected shell file (no temporary files in $HOME).
        if shell.exists():
            atomic_write(config_path.parent/'shell-before-ipak.txt',original.encode(),0o600)
        with shell.open('w') as f:
            f.write(updated);f.flush();os.fsync(f.fileno())
        shell.chmod(mode)
    print('Installed:',target)
    print('Open a new terminal, or run: source '+shlex.quote(str(shell)))
    print('Then: ipak install jq; jq --version; ipak remove jq')

if __name__=='__main__':
    main()
