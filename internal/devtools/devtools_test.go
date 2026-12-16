package devtools

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"github.com/Khojimatov14/iPak/internal/config"
	"github.com/Khojimatov14/iPak/internal/installer"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func mustWrite(t *testing.T, p string, b []byte) {
	t.Helper()
	if e := atomicWrite(p, b, 0644); e != nil {
		t.Fatal(e)
	}
}
func TestPackDeterministicAndExtractable(t *testing.T) {
	root := t.TempDir()
	mustWrite(t, filepath.Join(root, "bin/tool"), []byte("payload"))
	os.Chmod(filepath.Join(root, "bin/tool"), 0755)
	mustWrite(t, filepath.Join(root, "share/LICENSE"), []byte("license"))
	a, b := filepath.Join(t.TempDir(), "a.tar.gz"), filepath.Join(t.TempDir(), "b.tar.gz")
	if e := pack(root, a); e != nil {
		t.Fatal(e)
	}
	os.Chtimes(filepath.Join(root, "bin/tool"), time.Now(), time.Now())
	if e := pack(root, b); e != nil {
		t.Fatal(e)
	}
	x, _ := os.ReadFile(a)
	y, _ := os.ReadFile(b)
	if !bytes.Equal(x, y) {
		t.Fatal("archive depends on timestamps")
	}
	dest := t.TempDir()
	if e := installer.ExtractArchive(bytes.NewReader(x), dest); e != nil {
		t.Fatal(e)
	}
	out, _ := os.ReadFile(filepath.Join(dest, "bin/tool"))
	st, _ := os.Stat(filepath.Join(dest, "bin/tool"))
	if string(out) != "payload" || st.Mode().Perm() != 0755 {
		t.Fatal("archive lost content/permissions")
	}
}
func TestDownloadLimitsPinsAndCache(t *testing.T) {
	var count atomic.Int32
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { count.Add(1); w.Write([]byte("payload")) }))
	defer server.Close()
	old := client
	client = server.Client()
	t.Cleanup(func() { client = old })
	cache := t.TempDir()
	pin := Source{URL: server.URL, SHA256: strings.Repeat("0", 64)}
	if e := obtain(context.Background(), cache, "source.tar.gz", pin); e == nil {
		t.Fatal("accepted wrong source hash")
	}
	if _, e := os.Stat(filepath.Join(cache, "source.tar.gz")); !os.IsNotExist(e) {
		t.Fatal("persisted corrupt cache")
	}
	pin.SHA256 = digest([]byte("payload"))
	if e := obtain(context.Background(), cache, "source.tar.gz", pin); e != nil {
		t.Fatal(e)
	}
	n := count.Load()
	if e := obtain(context.Background(), cache, "source.tar.gz", pin); e != nil {
		t.Fatal(e)
	}
	if count.Load() != n {
		t.Fatal("did not use verified cache")
	}
	if _, e := get(context.Background(), client, server.URL, 2); e == nil {
		t.Fatal("oversized download accepted")
	}
	if _, e := get(context.Background(), client, "http://example.com/file", 2); e == nil {
		t.Fatal("non-HTTPS URL accepted")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, e := get(ctx, client, server.URL, 100); e == nil {
		t.Fatal("cancelled download succeeded")
	}
	if e := obtain(context.Background(), cache, "../escape", pin); e == nil {
		t.Fatal("unsafe cache filename accepted")
	}
}
func TestMemberAndMalformedSource(t *testing.T) {
	files := map[string][]byte{"root/Cargo.lock": []byte("root"), "root/fuzz/Cargo.lock": []byte("nested")}
	b, e := member(files, "Cargo.lock")
	if e != nil || string(b) != "root" {
		t.Fatal(e, string(b))
	}
	files["other/Cargo.lock"] = nil
	if _, e = member(files, "Cargo.lock"); e == nil {
		t.Fatal("ambiguous member accepted")
	}
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	tw.WriteHeader(&tar.Header{Name: "../escape", Size: 1, Typeflag: tar.TypeReg})
	tw.Write([]byte("x"))
	tw.Close()
	gz.Close()
	p := filepath.Join(t.TempDir(), "bad.tar.gz")
	mustWrite(t, p, buf.Bytes())
	if _, e = readTar(p); e == nil {
		t.Fatal("unsafe source archive accepted")
	}
}
func releaseFixture(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	payload := []byte("package")
	c := catalog.Catalog{SchemaVersion: 1, Sequence: 1, Packages: []catalog.Package{{Name: "test", Version: "1", License: "MIT", Artifacts: []catalog.Artifact{{OS: "darwin", Arch: "amd64", MinMacOS: "15", Filename: "test.tar.gz", SHA256: digest(payload)}}}}}
	if e := writeJSON(filepath.Join(dir, "catalog.json"), c); e != nil {
		t.Fatal(e)
	}
	mustWrite(t, filepath.Join(dir, "test.tar.gz"), payload)
	mustWrite(t, filepath.Join(dir, "catalog.json.sig"), []byte("old"))
	for _, n := range []string{"public.key", "PREVIEW.md", "ipak-darwin-amd64", "ipak-darwin-arm64"} {
		mustWrite(t, filepath.Join(dir, n), []byte(n))
	}
	mustWrite(t, filepath.Join(dir, "private.key"), []byte("must never upload"))
	return dir
}
func TestReleaseManifestAndChecksumAllowlist(t *testing.T) {
	dir := releaseFixture(t)
	before, _ := os.ReadFile(filepath.Join(dir, "catalog.json"))
	if e := ReleaseManifest(dir, DefaultRepo, "../../bad", 2); e == nil {
		t.Fatal("unsafe tag accepted")
	}
	if e := ReleaseManifest(dir, DefaultRepo, "v1.0.0", 1); e == nil {
		t.Fatal("sequence reuse accepted")
	}
	mustWrite(t, filepath.Join(dir, "test.tar.gz"), []byte("bad"))
	if e := ReleaseManifest(dir, DefaultRepo, "v1.0.0", 2); e == nil {
		t.Fatal("corrupt artifact accepted")
	}
	after, _ := os.ReadFile(filepath.Join(dir, "catalog.json"))
	if !bytes.Equal(before, after) {
		t.Fatal("failed preparation changed catalog")
	}
	mustWrite(t, filepath.Join(dir, "test.tar.gz"), []byte("package"))
	if e := ReleaseManifest(dir, DefaultRepo, "v1.0.0", 2); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(dir, "catalog.json.sig")); !os.IsNotExist(e) {
		t.Fatal("kept stale signature")
	}
	mustWrite(t, filepath.Join(dir, "catalog.json.sig"), []byte("new signature"))
	if e := Checksums(dir); e != nil {
		t.Fatal(e)
	}
	b, _ := os.ReadFile(filepath.Join(dir, "SHA256SUMS"))
	if strings.Contains(string(b), "private.key") {
		t.Fatal("private key in manifest")
	}
	c, e := catalog.Load(filepath.Join(dir, "catalog.json"))
	if e != nil || c.Sequence != 2 || !strings.Contains(c.Packages[0].Artifacts[0].URL, "/v1.0.0/test.tar.gz") {
		t.Fatal("bad release metadata", e)
	}
	if _, e = parseChecksums([]byte(strings.Repeat("a", 64) + "  ../escape\n")); e == nil {
		t.Fatal("unsafe checksum filename accepted")
	}
	if _, e = parseChecksums(append(b, b...)); e == nil {
		t.Fatal("duplicate checksum accepted")
	}
}
func TestPublishOnlyActivatesAfterSuccessfulUploads(t *testing.T) {
	for _, fail := range []bool{false, true} {
		t.Run(fmt.Sprint(fail), func(t *testing.T) {
			dir := releaseFixture(t)
			if e := ReleaseManifest(dir, DefaultRepo, "v1.0.0", 2); e != nil {
				t.Fatal(e)
			}
			mustWrite(t, filepath.Join(dir, "catalog.json.sig"), []byte("signature"))
			if e := Checksums(dir); e != nil {
				t.Fatal(e)
			}
			uploads, activated := 0, false
			var server *httptest.Server
			server = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("Authorization") != "Bearer test-token" {
					t.Error("missing auth")
				}
				switch {
				case r.Method == "POST" && strings.HasSuffix(r.URL.Path, "/releases"):
					json.NewEncoder(w).Encode(map[string]any{"id": 1, "html_url": "release", "upload_url": server.URL + "/uploads{?name}"})
				case r.URL.Path == "/uploads":
					uploads++
					if strings.Contains(r.URL.Query().Get("name"), "private") {
						t.Error("private key upload")
					}
					if fail {
						w.WriteHeader(503)
						return
					}
					fmt.Fprint(w, `{}`)
				case r.Method == "PATCH":
					activated = true
					fmt.Fprint(w, `{"id":1,"html_url":"published"}`)
				default:
					t.Errorf("unexpected request %s", r.URL.Path)
					w.WriteHeader(404)
				}
			}))
			defer server.Close()
			e := publish(context.Background(), githubAPI{base: server.URL, token: "test-token", client: server.Client()}, dir, DefaultRepo, "v1.0.0", strings.Repeat("a", 40), filepath.Join(dir, "PREVIEW.md"), true)
			if fail {
				if e == nil || activated {
					t.Fatal("published incomplete release")
				}
			} else if e != nil || !activated || uploads != 8 {
				t.Fatalf("publish lifecycle: uploads=%d activated=%v error=%v", uploads, activated, e)
			}
		})
	}
}
func userFixture(t *testing.T) UserInstall {
	t.Helper()
	base := t.TempDir()
	t.Setenv("IPAK_CONFIG", filepath.Join(base, "config/config.json"))
	bundle := filepath.Join(base, "bundle")
	os.Mkdir(bundle, 0755)
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	c := catalog.Catalog{SchemaVersion: 1, Sequence: 1, Expires: time.Now().Add(time.Hour), Packages: []catalog.Package{}}
	b, _ := json.Marshal(c)
	mustWrite(t, filepath.Join(bundle, "catalog.json"), b)
	mustWrite(t, filepath.Join(bundle, "catalog.json.sig"), []byte(hex.EncodeToString(ed25519.Sign(priv, b))))
	mustWrite(t, filepath.Join(bundle, "public.key"), []byte(hex.EncodeToString(pub)))
	cli := filepath.Join(base, "source-ipak")
	mustWrite(t, cli, []byte("fixture executable"))
	shell := filepath.Join(base, "zshrc")
	mustWrite(t, shell, []byte("# personal config\nexport EDITOR=vi\n"))
	return UserInstall{CLI: cli, Key: filepath.Join(bundle, "public.key"), Catalog: filepath.Join(bundle, "catalog.json"), Bundle: bundle, Root: filepath.Join(base, "root"), BinDir: filepath.Join(base, "bin"), Shell: shell}
}
func TestUserBootstrapIdempotenceAndOwnership(t *testing.T) {
	o := userFixture(t)
	if e := InstallUser(context.Background(), o); e != nil {
		t.Fatal(e)
	}
	before, _ := os.ReadFile(o.Shell)
	if e := InstallUser(context.Background(), o); e != nil {
		t.Fatal(e)
	}
	after, _ := os.ReadFile(o.Shell)
	if !bytes.Equal(before, after) || strings.Count(string(after), shellStart) != 1 || !strings.Contains(string(after), "export EDITOR=vi") {
		t.Fatal("damaged or duplicated shell config")
	}
	cfg, e := config.Load()
	if e != nil || cfg.Bundle == o.Bundle {
		t.Fatal("did not persist independent bundle", e)
	}
	mustWrite(t, filepath.Join(o.BinDir, "ipak"), []byte("unmanaged replacement"))
	if e = InstallUser(context.Background(), o); e == nil {
		t.Fatal("overwrote unmanaged CLI")
	}
}
func TestBadSignatureLeavesUserFilesUntouched(t *testing.T) {
	o := userFixture(t)
	before, _ := os.ReadFile(o.Shell)
	mustWrite(t, o.Catalog+".sig", []byte(strings.Repeat("0", 128)))
	if e := InstallUser(context.Background(), o); e == nil {
		t.Fatal("accepted invalid signature")
	}
	after, _ := os.ReadFile(o.Shell)
	if !bytes.Equal(before, after) {
		t.Fatal("modified shell despite failed trust")
	}
	if _, e := os.Stat(filepath.Join(o.BinDir, "ipak")); !os.IsNotExist(e) {
		t.Fatal("installed untrusted CLI")
	}
}
func TestShellMarkersAndQuoting(t *testing.T) {
	for _, bad := range []string{shellStart, shellEnd, shellStart + shellStart + shellEnd + shellEnd, shellEnd + shellStart} {
		if _, e := shellBlock(bad, "bin", "root"); e == nil {
			t.Fatal("accepted malformed markers")
		}
	}
	block, e := shellBlock("# preserved\n", "/tmp/it's bin", "/tmp/root")
	if e != nil || !strings.Contains(block, `'\''`) {
		t.Fatal("unsafe shell quoting", e)
	}
}

func TestSourceGlobalPAXCommentsDoNotCreateFilesystemEntries(t *testing.T) {
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	if e := tw.WriteHeader(&tar.Header{Name: "pax_global_header", Typeflag: tar.TypeXGlobalHeader, Format: tar.FormatPAX, PAXRecords: map[string]string{"comment": "source commit"}}); e != nil {
		t.Fatal(e)
	}
	if e := tw.WriteHeader(&tar.Header{Name: "tree-2.3.2/file.c", Typeflag: tar.TypeReg, Mode: 0644, Size: 6}); e != nil {
		t.Fatal(e)
	}
	tw.Write([]byte("source"))
	tw.Close()
	gz.Close()
	p := filepath.Join(t.TempDir(), "source.tar.gz")
	mustWrite(t, p, buf.Bytes())
	dest := t.TempDir()
	if e := unpackSource(p, dest); e != nil {
		t.Fatal(e)
	}
	b, e := os.ReadFile(filepath.Join(dest, "tree-2.3.2/file.c"))
	if e != nil || string(b) != "source" {
		t.Fatal("lost regular source", e)
	}
	if _, e = os.Stat(filepath.Join(dest, "pax_global_header")); !os.IsNotExist(e) {
		t.Fatal("materialized metadata header")
	}
}

func TestChildPATHDoesNotFallBackToParent(t *testing.T) {
	if _, e := command(context.Background(), "", []string{"PATH=" + t.TempDir()}, "sh", "-c", "exit 0"); e == nil {
		t.Fatal("executed program from parent PATH")
	}
}

func TestOnlineBootstrapNeedsNoLocalBundle(t *testing.T) {
	o := userFixture(t)
	o.Online = true
	o.Bundle = ""
	if e := InstallUser(context.Background(), o); e != nil {
		t.Fatal(e)
	}
	cfg, e := config.Load()
	if e != nil || cfg.Bundle != "" {
		t.Fatal("online bootstrap retained local bundle", e)
	}
}
