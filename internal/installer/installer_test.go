package installer

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"github.com/Khojimatov14/iPak/internal/platform"
	"github.com/Khojimatov14/iPak/internal/trust"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func archive(t *testing.T, headers []*tar.Header, contents [][]byte) []byte {
	t.Helper()
	var b bytes.Buffer
	gz := gzip.NewWriter(&b)
	tw := tar.NewWriter(gz)
	for i, h := range headers {
		if e := tw.WriteHeader(h); e != nil {
			t.Fatal(e)
		}
		if h.Typeflag == tar.TypeReg {
			if _, e := tw.Write(contents[i]); e != nil {
				t.Fatal(e)
			}
		}
	}
	if e := tw.Close(); e != nil {
		t.Fatal(e)
	}
	if e := gz.Close(); e != nil {
		t.Fatal(e)
	}
	return b.Bytes()
}
func TestExtractionRejectsUnsafeArchives(t *testing.T) {
	for _, name := range []string{"../escape", "..", "/absolute", "bin/../../escape", "bin/./escape", "bin\\escape"} {
		t.Run(name, func(t *testing.T) {
			b := archive(t, []*tar.Header{{Name: name, Mode: 0755, Typeflag: tar.TypeReg, Size: 1}}, [][]byte{[]byte("x")})
			if e := extract(bytes.NewReader(b), t.TempDir()); e == nil {
				t.Fatal("accepted unsafe archive")
			}
		})
	}
	for _, kind := range []byte{tar.TypeSymlink, tar.TypeLink, tar.TypeChar, tar.TypeFifo} {
		b := archive(t, []*tar.Header{{Name: "bin/link", Typeflag: kind, Linkname: "../../escape"}}, [][]byte{nil})
		if e := extract(bytes.NewReader(b), t.TempDir()); e == nil {
			t.Fatalf("accepted type %d", kind)
		}
	}
	b := archive(t, []*tar.Header{{Name: "bin/x", Mode: 0755, Typeflag: tar.TypeReg, Size: 1}, {Name: "bin/x", Mode: 0755, Typeflag: tar.TypeReg, Size: 1}}, [][]byte{[]byte("x"), []byte("y")})
	if e := extract(bytes.NewReader(b), t.TempDir()); e == nil {
		t.Fatal("accepted duplicate")
	}
}
func fixture(t *testing.T, bundle, name, command string) Item {
	t.Helper()
	// Minimal valid thin amd64 Mach-O header. Never executed.
	var executable bytes.Buffer
	for _, v := range []uint32{0xfeedfacf, 0x01000007, 3, 2, 0, 0, 0, 0} {
		binary.Write(&executable, binary.LittleEndian, v)
	}
	b := archive(t, []*tar.Header{{Name: "bin/" + command, Mode: 04755, Typeflag: tar.TypeReg, Size: int64(executable.Len())}}, [][]byte{executable.Bytes()})
	sum := sha256.Sum256(b)
	filename := name + ".tar.gz"
	if e := os.WriteFile(filepath.Join(bundle, filename), b, 0644); e != nil {
		t.Fatal(e)
	}
	return Item{Package: catalog.Package{Name: name, Version: "1.0", License: "MIT", Commands: []string{command}, Dependencies: []string{}}, Artifact: catalog.Artifact{OS: "darwin", Arch: "amd64", MinMacOS: "15.0", Filename: filename, SHA256: hex.EncodeToString(sum[:])}}
}
func snapshot(sequence int64) trust.Snapshot {
	return trust.Snapshot{Catalog: catalog.Catalog{SchemaVersion: 1, Sequence: sequence, Expires: time.Now().Add(time.Hour)}, Fingerprint: strings.Repeat("1", 64), Digest: strings.Repeat(string(rune('a'+sequence)), 64)}
}
func TestInstallRemoveAndTrust(t *testing.T) {
	root := filepath.Join(t.TempDir(), "store")
	bundle := t.TempDir()
	item := fixture(t, bundle, "first", "first")
	s, e := Open(root)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = Open(root); e == nil {
		t.Fatal("second writer obtained lock")
	}
	if e = s.Install(context.Background(), snapshot(1), []Item{item}, bundle); e != nil {
		t.Fatal(e)
	}
	if e = s.Check(); e != nil {
		t.Fatal(e)
	}
	st, e := os.Stat(filepath.Join(root, "bin/first"))
	if e != nil {
		t.Fatal(e)
	}
	if st.Mode()&os.ModeSetuid != 0 {
		t.Fatal("setuid preserved")
	}
	if e = s.Install(context.Background(), snapshot(1), []Item{item}, bundle); e != nil {
		t.Fatal("idempotent install:", e)
	}
	s.Close()
	s, e = Open(root)
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	if len(s.Records()) != 1 {
		t.Fatal("state not persisted")
	}
	if e = s.CheckTrust(snapshot(0)); e == nil {
		t.Fatal("rollback accepted")
	}
	changed := snapshot(1)
	changed.Digest = strings.Repeat("f", 64)
	if e = s.CheckTrust(changed); e == nil {
		t.Fatal("same-sequence equivocation accepted")
	}
	changed = snapshot(2)
	changed.Fingerprint = strings.Repeat("2", 64)
	if e = s.CheckTrust(changed); e == nil {
		t.Fatal("new key accepted")
	}
	if e = s.Remove([]string{"first"}); e != nil {
		t.Fatal(e)
	}
	if len(s.Records()) != 0 {
		t.Fatal("remove did not update state")
	}
	if _, e = os.Stat(filepath.Join(root, "bin/first")); !os.IsNotExist(e) {
		t.Fatal("removed command still present")
	}
	if e = s.CheckTrust(snapshot(0)); e == nil {
		t.Fatal("removal reset rollback state")
	}
}
func TestFailedBatchDoesNotChangeActiveGeneration(t *testing.T) {
	bundle := t.TempDir()
	one := fixture(t, bundle, "one", "one")
	two := fixture(t, bundle, "two", "two")
	three := fixture(t, bundle, "three", "three")
	s, e := Open(filepath.Join(t.TempDir(), "store"))
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	if e = s.Install(context.Background(), snapshot(1), []Item{one}, bundle); e != nil {
		t.Fatal(e)
	}
	before, _ := os.Readlink(filepath.Join(s.Root, "current"))
	three.Artifact.SHA256 = strings.Repeat("0", 64)
	if e = s.Install(context.Background(), snapshot(2), []Item{two, three}, bundle); e == nil {
		t.Fatal("corrupt batch accepted")
	}
	after, _ := os.Readlink(filepath.Join(s.Root, "current"))
	if before != after || len(s.Records()) != 1 {
		t.Fatal("failed transaction changed active state")
	}
	if _, e = os.Stat(filepath.Join(s.Root, "bin/two")); !os.IsNotExist(e) {
		t.Fatal("partial command visible")
	}
	if e = s.Check(); e != nil {
		t.Fatal(e)
	}
}
func TestConflictAndDependencyProtection(t *testing.T) {
	bundle := t.TempDir()
	one := fixture(t, bundle, "one", "shared")
	two := fixture(t, bundle, "two", "two")
	two.Package.Dependencies = []string{"one"}
	s, e := Open(filepath.Join(t.TempDir(), "store"))
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	if e = s.Install(context.Background(), snapshot(1), []Item{one, two}, bundle); e != nil {
		t.Fatal(e)
	}
	if e = s.Remove([]string{"one"}); e == nil {
		t.Fatal("removed needed dependency")
	}
	conflict := fixture(t, bundle, "other", "shared")
	if e = s.Install(context.Background(), snapshot(2), []Item{conflict}, bundle); e == nil {
		t.Fatal("command ownership conflict accepted")
	}
	if e = s.Remove([]string{"one", "two"}); e != nil {
		t.Fatal(e)
	}
}
func TestResolver(t *testing.T) {
	bundle := t.TempDir()
	a := fixture(t, bundle, "a", "a")
	b := fixture(t, bundle, "b", "b")
	a.Package.Dependencies = []string{"b"}
	a.Package.Artifacts = []catalog.Artifact{a.Artifact}
	b.Package.Artifacts = []catalog.Artifact{b.Artifact}
	c := catalog.Catalog{SchemaVersion: 1, Packages: []catalog.Package{a.Package, b.Package}}
	p := platform.Platform{OS: "darwin", Arch: "amd64", Version: "15.1"}
	plan, e := Plan(c, []string{"a"}, p)
	if e != nil || len(plan) != 2 || plan[0].Package.Name != "b" {
		t.Fatalf("dependency order: %v %v", plan, e)
	}
	p.Arch = "arm64"
	if _, e = Plan(c, []string{"a"}, p); e == nil {
		t.Fatal("missing architecture accepted")
	}
	p.Arch = "amd64"
	p.Version = "14.9"
	if _, e = Plan(c, []string{"a"}, p); e == nil {
		t.Fatal("old macOS accepted")
	}
	p.Version = "15.0"
	c.Packages[1].Dependencies = []string{"a"}
	if _, e = Plan(c, []string{"a"}, p); e == nil {
		t.Fatal("cycle accepted")
	}
}
func TestRejectBinAndStorageSymlink(t *testing.T) {
	root := t.TempDir()
	if e := os.Mkdir(filepath.Join(root, "bin"), 0755); e != nil {
		t.Fatal(e)
	}
	if _, e := Open(root); e == nil {
		t.Fatal("overwrote unrelated bin")
	}
	root = t.TempDir()
	if e := os.Symlink(t.TempDir(), filepath.Join(root, "packages")); e != nil {
		t.Fatal(e)
	}
	if _, e := Open(root); e == nil {
		t.Fatal("accepted storage symlink")
	}
}

func TestCorruptCacheIsReverifiedAndCancelledInstallIsInvisible(t *testing.T) {
	bundle := t.TempDir()
	item := fixture(t, bundle, "one", "one")
	s, e := Open(filepath.Join(t.TempDir(), "store"))
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	if e = os.WriteFile(filepath.Join(s.Root, "cache", item.Artifact.SHA256), []byte("tampered cache"), 0600); e != nil {
		t.Fatal(e)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if e = s.Install(ctx, snapshot(1), []Item{item}, bundle); e == nil {
		t.Fatal("cancelled install committed")
	}
	if _, e = os.Readlink(filepath.Join(s.Root, "current")); !os.IsNotExist(e) {
		t.Fatal("cancelled install became active")
	}
	if e = s.Install(context.Background(), snapshot(1), []Item{item}, bundle); e != nil {
		t.Fatal(e)
	}
	cached, e := os.ReadFile(filepath.Join(s.Root, "cache", item.Artifact.SHA256))
	if e != nil {
		t.Fatal(e)
	}
	sum := sha256.Sum256(cached)
	if hex.EncodeToString(sum[:]) != item.Artifact.SHA256 {
		t.Fatal("corrupted cache retained")
	}
}
func TestIncompleteGenerationIsNotActivated(t *testing.T) {
	bundle := t.TempDir()
	item := fixture(t, bundle, "one", "one")
	root := filepath.Join(t.TempDir(), "store")
	s, e := Open(root)
	if e != nil {
		t.Fatal(e)
	}
	if e = s.Install(context.Background(), snapshot(1), []Item{item}, bundle); e != nil {
		t.Fatal(e)
	}
	active, e := os.Readlink(filepath.Join(root, "current"))
	if e != nil {
		t.Fatal(e)
	}
	s.Close()
	// Simulate a process dying after creating a new generation but before switching current.
	orphan := filepath.Join(root, "generations/gen-interrupted")
	if e = os.Mkdir(orphan, 0755); e != nil {
		t.Fatal(e)
	}
	if e = os.WriteFile(filepath.Join(orphan, "state.json"), []byte("partial JSON"), 0600); e != nil {
		t.Fatal(e)
	}
	s, e = Open(root)
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	after, _ := os.Readlink(filepath.Join(root, "current"))
	if active != after || len(s.Records()) != 1 {
		t.Fatal("incomplete generation affected active state")
	}
	if e = s.Check(); e != nil {
		t.Fatal(e)
	}
}
func TestInvalidExecutableDoesNotActivate(t *testing.T) {
	bundle := t.TempDir()
	item := fixture(t, bundle, "bad", "bad")
	b := archive(t, []*tar.Header{{Name: "bin/bad", Mode: 0755, Typeflag: tar.TypeReg, Size: 3}}, [][]byte{[]byte("bad")})
	sum := sha256.Sum256(b)
	item.Artifact.SHA256 = hex.EncodeToString(sum[:])
	os.WriteFile(filepath.Join(bundle, item.Artifact.Filename), b, 0644)
	s, e := Open(filepath.Join(t.TempDir(), "store"))
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	if e = s.Install(context.Background(), snapshot(1), []Item{item}, bundle); e == nil {
		t.Fatal("invalid binary accepted")
	}
	if len(s.Records()) != 0 {
		t.Fatal("invalid binary installed")
	}
}

func TestExtractionCannotFollowExistingDirectorySymlinkOutsideRoot(t *testing.T) {
	for _, kind := range []byte{tar.TypeReg, tar.TypeDir} {
		t.Run(string(kind), func(t *testing.T) {
			dest := t.TempDir()
			outside := t.TempDir()
			if err := os.Symlink(outside, filepath.Join(dest, "bin")); err != nil {
				t.Fatal(err)
			}
			header := &tar.Header{Name: "bin/escape", Mode: 0755, Typeflag: kind}
			var content []byte
			if kind == tar.TypeReg {
				content = []byte("x")
				header.Size = 1
			}
			payload := archive(t, []*tar.Header{header}, [][]byte{content})
			if err := extract(bytes.NewReader(payload), dest); err == nil {
				t.Fatal("followed directory symlink outside extraction root")
			}
			if _, err := os.Stat(filepath.Join(outside, "escape")); !os.IsNotExist(err) {
				t.Fatal("wrote outside extraction root")
			}
		})
	}
}
