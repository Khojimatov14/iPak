package installer

import (
	"context"
	"github.com/Khojimatov14/iPak/internal/platform"
	"github.com/Khojimatov14/iPak/internal/trust"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// Opt-in integration test: authenticates and installs the actual six artifacts,
// including ARM payloads on an Intel host. This does NOT execute ARM code.
func TestRealBundle(t *testing.T) {
	bundle := os.Getenv("IPAK_TEST_BUNDLE")
	if bundle == "" {
		t.Skip("set IPAK_TEST_BUNDLE to test real artifacts")
	}
	snapshot, e := trust.Read(filepath.Join(bundle, "catalog.json"), filepath.Join(bundle, "catalog.json.sig"), filepath.Join(bundle, "dev-public.key"), time.Now())
	if e != nil {
		t.Fatal(e)
	}
	for _, arch := range []string{"amd64", "arm64"} {
		t.Run(arch, func(t *testing.T) {
			plan, e := Plan(snapshot.Catalog, []string{"jq", "ripgrep", "tree"}, platform.Platform{OS: "darwin", Arch: arch, Version: "15.8.3"})
			if e != nil {
				t.Fatal(e)
			}
			s, e := Open(filepath.Join(t.TempDir(), "root"))
			if e != nil {
				t.Fatal(e)
			}
			defer s.Close()
			if e = s.Install(context.Background(), snapshot, plan, bundle); e != nil {
				t.Fatal(e)
			}
			if e = s.Check(); e != nil {
				t.Fatal(e)
			}
			if len(s.Records()) != 3 {
				t.Fatal("incomplete real install")
			}
			if e = s.Remove([]string{"jq", "ripgrep", "tree"}); e != nil {
				t.Fatal(e)
			}
		})
	}
}
