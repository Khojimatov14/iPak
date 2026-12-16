package devtools

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"debug/macho"
	"encoding/json"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"github.com/Khojimatov14/iPak/internal/installer"
	"github.com/Khojimatov14/iPak/internal/platform"
	"io"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

type Source struct {
	URL    string `json:"url"`
	SHA256 string `json:"sha256"`
}

var treeSources = []string{"color.c", "file.c", "filter.c", "hash.c", "html.c", "info.c", "json.c", "list.c", "tree.c", "unix.c", "util.c", "xml.c", "strverscmp.c"}

func readLock(p string) (map[string]Source, error) {
	b, e := os.ReadFile(p)
	if e != nil {
		return nil, e
	}
	var m map[string]Source
	e = json.Unmarshal(b, &m)
	if e == nil && len(m) == 0 {
		return nil, fmt.Errorf("empty source lock: %s", p)
	}
	return m, e
}
func obtain(ctx context.Context, cache, name string, s Source) error {
	if !catalog.ValidName(name) || len(s.SHA256) != 64 {
		return fmt.Errorf("invalid source pin: %s", name)
	}
	p := filepath.Join(cache, name)
	if got, e := fileDigest(p); e == nil && got == s.SHA256 {
		return nil
	}
	b, e := get(ctx, client, s.URL, maxAsset)
	if e != nil {
		return e
	}
	if digest(b) != s.SHA256 {
		return fmt.Errorf("upstream SHA-256 mismatch: %s", name)
	}
	return atomicWrite(p, b, 0644)
}
func downloads(ctx context.Context, cache string, inputs map[string]Source) error {
	if e := os.MkdirAll(cache, 0755); e != nil {
		return e
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	jobs := make(chan string, len(inputs))
	for _, name := range sortedKeys(inputs) {
		jobs <- name
	}
	close(jobs)
	var wg sync.WaitGroup
	var once sync.Once
	var result error
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for name := range jobs {
				if ctx.Err() != nil {
					return
				}
				if e := obtain(ctx, cache, name, inputs[name]); e != nil {
					once.Do(func() { result = e; cancel() })
					return
				}
			}
		}()
	}
	wg.Wait()
	if result != nil {
		return result
	}
	return ctx.Err()
}
func readTar(p string) (map[string][]byte, error) {
	f, e := os.Open(p)
	if e != nil {
		return nil, e
	}
	defer f.Close()
	gz, e := gzip.NewReader(f)
	if e != nil {
		return nil, e
	}
	defer gz.Close()
	budget := &io.LimitedReader{R: gz, N: installer.MaxExpanded + installer.MaxFiles*2048 + 1}
	tr := tar.NewReader(budget)
	files := map[string][]byte{}
	var total int64
	for count := 0; ; count++ {
		h, e := tr.Next()
		if e == io.EOF {
			_, e = io.Copy(io.Discard, budget)
			if e != nil {
				return nil, e
			}
			if budget.N == 0 {
				return nil, fmt.Errorf("source archive stream limit exceeded")
			}
			return files, nil
		}
		if e != nil {
			return nil, e
		}
		if count >= installer.MaxFiles {
			return nil, fmt.Errorf("too many source entries")
		}
		if !filepath.IsLocal(h.Name) || path.Clean(strings.TrimSuffix(h.Name, "/")) != strings.TrimSuffix(h.Name, "/") {
			return nil, fmt.Errorf("unsafe source entry")
		}
		if h.Typeflag != tar.TypeReg && h.Typeflag != tar.TypeRegA {
			continue
		}
		if h.Size < 0 || h.Size > installer.MaxExpanded-total {
			return nil, fmt.Errorf("oversized source archive")
		}
		total += h.Size
		if _, ok := files[h.Name]; ok {
			return nil, fmt.Errorf("duplicate source entry")
		}
		b, e := io.ReadAll(io.LimitReader(tr, h.Size))
		if e != nil {
			return nil, e
		}
		if int64(len(b)) != h.Size {
			return nil, io.ErrUnexpectedEOF
		}
		files[h.Name] = b
	}
}
func member(files map[string][]byte, suffix string) ([]byte, error) {
	var names []string
	for n := range files {
		if strings.HasSuffix(n, "/"+suffix) {
			names = append(names, n)
		}
	}
	sort.Slice(names, func(i, j int) bool {
		a, b := strings.Count(names[i], "/"), strings.Count(names[j], "/")
		if a == b {
			return names[i] < names[j]
		}
		return a < b
	})
	if len(names) == 0 || (len(names) > 1 && strings.Count(names[0], "/") == strings.Count(names[1], "/")) {
		return nil, fmt.Errorf("missing/ambiguous source member: %s", suffix)
	}
	return files[names[0]], nil
}
func notices(files map[string][]byte) map[string][]byte {
	out := map[string][]byte{}
	for n, b := range files {
		base := strings.ToUpper(path.Base(n))
		for _, prefix := range []string{"LICEN", "COPYING", "NOTICE", "UNLICENSE"} {
			if strings.HasPrefix(base, prefix) {
				out[n] = b
				break
			}
		}
	}
	return out
}
func pack(root, dest string) error {
	f, e := os.Create(dest)
	if e != nil {
		return e
	}
	gz := gzip.NewWriter(f)
	tw := tar.NewWriter(gz)
	e = filepath.WalkDir(root, func(p string, d os.DirEntry, e error) error {
		if e != nil {
			return e
		}
		if d.IsDir() {
			return nil
		}
		info, e := d.Info()
		if e != nil {
			return e
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("non-regular package entry")
		}
		rel, e := filepath.Rel(root, p)
		if e != nil {
			return e
		}
		mode := int64(0644)
		if info.Mode()&0111 != 0 {
			mode = 0755
		}
		if e = tw.WriteHeader(&tar.Header{Name: filepath.ToSlash(rel), Size: info.Size(), Mode: mode, Typeflag: tar.TypeReg, Format: tar.FormatUSTAR}); e != nil {
			return e
		}
		in, e := os.Open(p)
		if e != nil {
			return e
		}
		_, e = io.Copy(tw, in)
		ce := in.Close()
		if e != nil {
			return e
		}
		return ce
	})
	for _, close := range []func() error{tw.Close, gz.Close, f.Close} {
		ce := close()
		if e == nil {
			e = ce
		}
	}
	return e
}
func audit(ctx context.Context, binary, arch string) (string, []string, error) {
	f, e := macho.Open(binary)
	if e != nil {
		return "", nil, e
	}
	defer f.Close()
	want := macho.CpuAmd64
	if arch == "arm64" {
		want = macho.CpuArm64
	}
	if f.Cpu != want || f.Type != macho.TypeExec {
		return "", nil, fmt.Errorf("wrong executable architecture/type")
	}
	libs, e := f.ImportedLibraries()
	if e != nil {
		return "", nil, e
	}
	for _, lib := range libs {
		if !strings.HasPrefix(lib, "/usr/lib/") && !strings.HasPrefix(lib, "/System/Library/") {
			return "", nil, fmt.Errorf("non-system dependency %s", lib)
		}
	}
	minimum := "15.0"
	found := false
	for _, load := range f.Loads {
		raw := load.Raw()
		if len(raw) < 12 {
			continue
		}
		cmd := f.ByteOrder.Uint32(raw)
		offset := 8
		if cmd == 0x32 {
			if len(raw) < 16 || f.ByteOrder.Uint32(raw[8:]) != 1 {
				return "", nil, fmt.Errorf("non-macOS build target")
			}
			offset = 12
		} else if cmd != 0x24 {
			continue
		}
		found = true
		v := f.ByteOrder.Uint32(raw[offset:])
		version := fmt.Sprintf("%d.%d.%d", v>>16, (v>>8)&255, v&255)
		cmp, e := platform.Compare(version, minimum)
		if e != nil {
			return "", nil, e
		}
		if cmp > 0 {
			minimum = version
		}
	}
	if !found {
		return "", nil, fmt.Errorf("missing minimum macOS load command")
	}
	if _, e = command(ctx, "", nil, "codesign", "--verify", "--strict", binary); e != nil {
		return "", nil, e
	}
	return minimum, libs, nil
}
func put(root, name string, b []byte, executable bool) error {
	mode := os.FileMode(0644)
	if executable {
		mode = 0755
	}
	return atomicWrite(filepath.Join(root, filepath.FromSlash(name)), b, mode)
}
func Prepare(ctx context.Context, project, cache, out string, sequence int64) error {
	if runtime.GOOS != "darwin" {
		return fmt.Errorf("package preparation requires macOS and Xcode Command Line Tools")
	}
	if sequence < 1 {
		return fmt.Errorf("positive --sequence required")
	}
	var e error
	project, e = abs(project)
	if e != nil {
		return e
	}
	cache, e = abs(cache)
	if e != nil {
		return e
	}
	out, e = abs(out)
	if e != nil {
		return e
	}
	if old, e := catalog.Load(filepath.Join(out, "catalog.json")); e == nil {
		if old.Sequence >= sequence {
			return fmt.Errorf("sequence must exceed existing catalog")
		}
	} else if !os.IsNotExist(e) {
		return e
	}
	inputs, e := readLock(filepath.Join(project, "recipes/sources.lock.json"))
	if e != nil {
		return e
	}
	deps, e := readLock(filepath.Join(project, "recipes/ripgrep-dependencies.lock.json"))
	if e != nil {
		return e
	}
	for n, s := range deps {
		if _, ok := inputs[n]; ok {
			return fmt.Errorf("duplicate source pin %s", n)
		}
		inputs[n] = s
	}
	if e = downloads(ctx, cache, inputs); e != nil {
		return e
	}
	allNotices := map[string][]byte{}
	for _, n := range append(sortedKeys(deps), "rg-source.tar.gz") {
		files, e := readTar(filepath.Join(cache, n))
		if e != nil {
			return e
		}
		for name, b := range notices(files) {
			allNotices[name] = b
		}
	}
	jqFiles, e := readTar(filepath.Join(cache, "jq-source.tar.gz"))
	if e != nil {
		return e
	}
	rgSource, e := readTar(filepath.Join(cache, "rg-source.tar.gz"))
	if e != nil {
		return e
	}
	work, e := os.MkdirTemp("", "ipak-prepare-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(work)
	treeRoot := filepath.Join(work, "source")
	if e = os.Mkdir(treeRoot, 0755); e != nil {
		return e
	}
	e = unpackSource(filepath.Join(cache, "tree-source.tar.gz"), treeRoot)
	if e != nil {
		return e
	}
	treeRoot = filepath.Join(treeRoot, "tree-2.3.2")
	if e = os.MkdirAll(out, 0755); e != nil {
		return e
	}
	output, e := os.MkdirTemp(out, ".prepare-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(output)
	c := catalog.Catalog{SchemaVersion: 1, Sequence: sequence, Expires: time.Now().UTC().Add(30 * 24 * time.Hour), Packages: []catalog.Package{}}
	specs := []struct{ name, version, cmd, license, summary string }{{"jq", "1.8.2", "jq", "MIT", "Command-line JSON processor"}, {"ripgrep", "16.0.0", "rg", "MIT OR Unlicense", "Recursive regex search"}, {"tree", "2.3.2", "tree", "GPL-2.0-or-later", "Directory tree listing"}}
	for _, spec := range specs {
		pkg := catalog.Package{Name: spec.name, Version: spec.version, Commands: []string{spec.cmd}, License: spec.license, Summary: spec.summary, Dependencies: []string{}, Artifacts: []catalog.Artifact{}}
		for _, arch := range []string{"amd64", "arm64"} {
			if e = ctx.Err(); e != nil {
				return e
			}
			stage := filepath.Join(work, spec.name+"-"+arch)
			if e = os.Mkdir(stage, 0755); e != nil {
				return e
			}
			var used, build []string
			method := "repacked official upstream release"
			switch spec.name {
			case "jq":
				b, e := os.ReadFile(filepath.Join(cache, "jq-"+arch))
				if e != nil {
					return e
				}
				if e = put(stage, "bin/jq", b, true); e != nil {
					return e
				}
				for from, to := range map[string]string{"jq-1.8.2/COPYING": "COPYING", "jq-1.8.2/vendor/oniguruma/COPYING": "oniguruma-COPYING"} {
					b, ok := jqFiles[from]
					if !ok {
						return fmt.Errorf("missing jq license %s", from)
					}
					if e = put(stage, "share/licenses/jq/"+to, b, false); e != nil {
						return e
					}
				}
				used = []string{"jq-" + arch, "jq-source.tar.gz"}
			case "ripgrep":
				files, e := readTar(filepath.Join(cache, "rg-"+arch+".tar.gz"))
				if e != nil {
					return e
				}
				b, e := member(files, "rg")
				if e != nil {
					return e
				}
				if e = put(stage, "bin/rg", b, true); e != nil {
					return e
				}
				for _, name := range []string{"COPYING", "LICENSE-MIT", "UNLICENSE"} {
					b, e := member(files, name)
					if e != nil {
						return e
					}
					if e = put(stage, "share/licenses/ripgrep/"+name, b, false); e != nil {
						return e
					}
				}
				b, e = member(files, "doc/rg.1")
				if e != nil {
					return e
				}
				if e = put(stage, "share/man/man1/rg.1", b, false); e != nil {
					return e
				}
				for _, name := range sortedKeys(allNotices) {
					if e = put(stage, "share/licenses/ripgrep/dependencies/"+name, allNotices[name], false); e != nil {
						return e
					}
				}
				b, e = member(rgSource, "Cargo.lock")
				if e != nil {
					return e
				}
				if e = put(stage, "share/sources/ripgrep-Cargo.lock", b, false); e != nil {
					return e
				}
				used = append([]string{"rg-" + arch + ".tar.gz", "rg-source.tar.gz"}, sortedKeys(deps)...)
			case "tree":
				target := filepath.Join(stage, "bin/tree")
				if e = os.MkdirAll(filepath.Dir(target), 0755); e != nil {
					return e
				}
				targetArch := "x86_64"
				if arch == "arm64" {
					targetArch = "arm64"
				}
				build = append([]string{"clang", "-arch", targetArch, "-mmacosx-version-min=15.0", "-O2", "-std=c11", "-D_LARGEFILE_SOURCE", "-D_FILE_OFFSET_BITS=64", "-o", "bin/tree"}, treeSources...)
				actual := append([]string{}, build...)
				actual[9] = target
				if _, e = command(ctx, treeRoot, nil, actual...); e != nil {
					return e
				}
				for from, to := range map[string]string{"LICENSE": "share/licenses/tree/LICENSE", "doc/tree.1": "share/man/man1/tree.1"} {
					b, e := os.ReadFile(filepath.Join(treeRoot, from))
					if e != nil {
						return e
					}
					if e = put(stage, to, b, false); e != nil {
						return e
					}
				}
				b, e := os.ReadFile(filepath.Join(cache, "tree-source.tar.gz"))
				if e != nil {
					return e
				}
				if e = put(stage, "share/sources/tree-2.3.2.tar.gz", b, false); e != nil {
					return e
				}
				instructions := append([]string{}, build...)
				instructions[9] = "tree"
				if e = put(stage, "share/sources/BUILD.txt", []byte("Unpack source; in tree-2.3.2 run:\n"+strings.Join(instructions, " ")+"\nNo source modifications. Requires Apple Xcode Command Line Tools.\n"), false); e != nil {
					return e
				}
				used = []string{"tree-source.tar.gz"}
				method = "cross-compiled source"
			}
			binary := filepath.Join(stage, "bin", spec.cmd)
			if _, e = command(ctx, "", nil, "codesign", "--force", "--sign", "-", "--timestamp=none", binary); e != nil {
				return e
			}
			minimum, libs, e := audit(ctx, binary, arch)
			if e != nil {
				return e
			}
			pins := map[string]Source{}
			for _, n := range used {
				pins[n] = inputs[n]
			}
			provenance := map[string]any{"package": spec.name, "version": spec.version, "arch": arch, "min_macos": minimum, "inputs": pins, "method": method, "system_dependencies": libs, "build_command": build, "codesign": "local ad-hoc, timestamp disabled; not notarized"}
			if e = writeJSON(filepath.Join(stage, "share/ipak/provenance.json"), provenance); e != nil {
				return e
			}
			filename := fmt.Sprintf("%s-%s-darwin-%s.tar.gz", spec.name, spec.version, arch)
			dest := filepath.Join(output, filename)
			if e = pack(stage, dest); e != nil {
				return e
			}
			hash, e := fileDigest(dest)
			if e != nil {
				return e
			}
			pkg.Artifacts = append(pkg.Artifacts, catalog.Artifact{OS: "darwin", Arch: arch, MinMacOS: minimum, Filename: filename, SHA256: hash})
			fmt.Println(filename, hash)
		}
		c.Packages = append(c.Packages, pkg)
	}
	if e = c.Validate(); e != nil {
		return e
	}
	if e = writeJSON(filepath.Join(output, "catalog.json"), c); e != nil {
		return e
	}
	if e = removeIfPresent(filepath.Join(out, "catalog.json.sig")); e != nil {
		return e
	}
	for _, p := range c.Packages {
		for _, a := range p.Artifacts {
			if e = os.Rename(filepath.Join(output, a.Filename), filepath.Join(out, a.Filename)); e != nil {
				return e
			}
		}
	}
	if e = os.Rename(filepath.Join(output, "catalog.json"), filepath.Join(out, "catalog.json")); e != nil {
		return e
	}
	fmt.Println("Unsigned catalog ready; sign with an explicitly trusted development/release key.")
	return nil
}

// Source tarballs can contain global PAX comments. Read their ordinary files,
// then create files under os.Root; metadata records never become filesystem objects.
func unpackSource(archive, dest string) error {
	files, e := readTar(archive)
	if e != nil {
		return e
	}
	root, e := os.OpenRoot(dest)
	if e != nil {
		return e
	}
	defer root.Close()
	for _, name := range sortedKeys(files) {
		local, e := filepath.Localize(name)
		if e != nil {
			return e
		}
		if e = root.MkdirAll(filepath.Dir(local), 0755); e != nil {
			return e
		}
		f, e := root.OpenFile(local, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
		if e != nil {
			return e
		}
		_, e = f.Write(files[name])
		ce := f.Close()
		if e != nil {
			return e
		}
		if ce != nil {
			return ce
		}
	}
	return nil
}
