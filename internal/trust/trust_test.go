package trust

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSignedCatalog(t *testing.T) {
	pub, priv, e := ed25519.GenerateKey(rand.Reader)
	if e != nil {
		t.Fatal(e)
	}
	root := t.TempDir()
	path := filepath.Join(root, "catalog.json")
	key := path + ".key"
	sig := path + ".sig"
	now := time.Now()
	if e = os.WriteFile(key, []byte(hex.EncodeToString(pub)), 0644); e != nil {
		t.Fatal(e)
	}
	write := func(c catalog.Catalog) {
		t.Helper()
		b, e := json.Marshal(c)
		if e != nil {
			t.Fatal(e)
		}
		if e = os.WriteFile(path, b, 0644); e != nil {
			t.Fatal(e)
		}
		if e = os.WriteFile(sig, []byte(hex.EncodeToString(ed25519.Sign(priv, b))), 0644); e != nil {
			t.Fatal(e)
		}
	}
	c := catalog.Catalog{SchemaVersion: 1, Sequence: 1, Expires: now.Add(time.Hour), Packages: []catalog.Package{}}
	write(c)
	if _, e = Read(path, sig, key, now); e != nil {
		t.Fatal(e)
	}
	b, _ := os.ReadFile(path)
	os.WriteFile(path, append(b, ' '), 0644)
	if _, e = Read(path, sig, key, now); e == nil {
		t.Fatal("tampered bytes accepted")
	}
	c.Expires = now.Add(-time.Second)
	write(c)
	if _, e = Read(path, sig, key, now); e == nil {
		t.Fatal("expired snapshot accepted")
	}
	c.Expires = now.Add(time.Hour)
	c.Sequence = 0
	write(c)
	if _, e = Read(path, sig, key, now); e == nil {
		t.Fatal("missing sequence accepted")
	}
}
