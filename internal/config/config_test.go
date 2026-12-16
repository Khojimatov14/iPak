package config

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"github.com/Khojimatov14/iPak/internal/trust"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSetupCopiesAuthenticatedInputsAndSurvivesMovedSource(t *testing.T) {
	base := t.TempDir()
	src := filepath.Join(base, "source")
	os.Mkdir(src, 0700)
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	b, _ := json.Marshal(catalog.Catalog{SchemaVersion: 1, Sequence: 1, Expires: time.Now().Add(time.Hour), Packages: []catalog.Package{}})
	os.WriteFile(filepath.Join(src, "catalog.json"), b, 0600)
	os.WriteFile(filepath.Join(src, "catalog.json.sig"), []byte(hex.EncodeToString(ed25519.Sign(priv, b))), 0600)
	os.WriteFile(filepath.Join(src, "pub.key"), []byte(hex.EncodeToString(pub)), 0600)
	configPath := filepath.Join(base, "config/config.json")
	c, e := Configure(configPath, Config{Root: filepath.Join(base, "root"), Catalog: filepath.Join(src, "catalog.json"), Key: filepath.Join(src, "pub.key"), Bundle: src})
	if e != nil {
		t.Fatal(e)
	}
	if e = os.RemoveAll(src); e != nil {
		t.Fatal(e)
	}
	loaded, e := LoadFile(configPath)
	if e != nil || loaded != c {
		t.Fatalf("config persistence: %v %v", loaded, e)
	}
	if _, e = trust.Read(c.Catalog, c.Signature, c.Key, time.Now()); e != nil {
		t.Fatal("source move broke saved catalog:", e)
	}
	if !filepath.IsAbs(c.Bundle) || c.Bundle == src {
		t.Fatal("bundle was not copied")
	}
}
func TestSetupDoesNotSaveUntrustedCatalog(t *testing.T) {
	base := t.TempDir()
	pub, _, _ := ed25519.GenerateKey(rand.Reader)
	os.WriteFile(filepath.Join(base, "catalog.json"), []byte(`{"schema_version":1}`), 0600)
	os.WriteFile(filepath.Join(base, "catalog.json.sig"), []byte(hex.EncodeToString(make([]byte, 64))), 0600)
	os.WriteFile(filepath.Join(base, "pub.key"), []byte(hex.EncodeToString(pub)), 0600)
	path := filepath.Join(base, "config/config.json")
	if _, e := Configure(path, Config{Root: filepath.Join(base, "root"), Catalog: filepath.Join(base, "catalog.json"), Key: filepath.Join(base, "pub.key")}); e == nil {
		t.Fatal("accepted bad signature")
	}
	if _, e := os.Stat(path); !os.IsNotExist(e) {
		t.Fatal("untrusted config saved")
	}
}
func TestConfigRejectsRelativePaths(t *testing.T) {
	p := filepath.Join(t.TempDir(), "config.json")
	os.WriteFile(p, []byte(`{"catalog":"dist/catalog.json"}`), 0600)
	if _, e := LoadFile(p); e == nil {
		t.Fatal("accepted working-directory-dependent config")
	}
}
