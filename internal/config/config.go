// Package config stores explicit user defaults independently of the working directory.
package config

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/installer"
	"github.com/Khojimatov14/iPak/internal/trust"
	"io"
	"os"
	"path/filepath"
	"time"
)

type Config struct {
	Root      string `json:"root"`
	Catalog   string `json:"catalog"`
	Signature string `json:"signature"`
	Key       string `json:"key"`
	Bundle    string `json:"bundle"`
}

func Path() (string, error) {
	if p := os.Getenv("IPAK_CONFIG"); p != "" {
		return filepath.Abs(p)
	}
	home, e := os.UserHomeDir()
	if e != nil {
		return "", e
	}
	return filepath.Join(home, ".config/ipak/config.json"), nil
}
func Load() (Config, error) {
	p, e := Path()
	if e != nil {
		return Config{}, e
	}
	return LoadFile(p)
}
func LoadFile(p string) (Config, error) {
	var c Config
	f, e := os.Open(p)
	if os.IsNotExist(e) {
		return c, nil
	}
	if e != nil {
		return c, e
	}
	defer f.Close()
	d := json.NewDecoder(io.LimitReader(f, 64<<10))
	d.DisallowUnknownFields()
	if e = d.Decode(&c); e != nil {
		return c, fmt.Errorf("invalid iPak config: %w", e)
	}
	var extra any
	if d.Decode(&extra) != io.EOF {
		return c, fmt.Errorf("invalid trailing config data")
	}
	for _, p := range []string{c.Root, c.Catalog, c.Signature, c.Key, c.Bundle} {
		if p != "" && !filepath.IsAbs(p) {
			return c, fmt.Errorf("config paths must be absolute")
		}
	}
	return c, nil
}
func save(path string, c Config) error {
	if e := os.MkdirAll(filepath.Dir(path), 0700); e != nil {
		return e
	}
	f, e := os.CreateTemp(filepath.Dir(path), ".config-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	b, e := json.MarshalIndent(c, "", "  ")
	if e == nil {
		_, e = f.Write(append(b, '\n'))
	}
	if e == nil {
		e = f.Sync()
	}
	ce := f.Close()
	if e != nil {
		return e
	}
	if ce != nil {
		return ce
	}
	return os.Rename(f.Name(), path)
}

// Configure authenticates the explicitly selected key/catalog and copies the bundle
// to a private user repository, so moving/deleting the project does not break installs.
func Configure(configPath string, source Config) (Config, error) {
	if source.Root == "" || source.Catalog == "" || source.Key == "" {
		return Config{}, fmt.Errorf("setup requires --root, --catalog and an explicitly trusted --key")
	}
	var e error
	for _, p := range []*string{&source.Root, &source.Catalog, &source.Key, &source.Bundle} {
		if *p != "" {
			*p, e = filepath.Abs(*p)
			if e != nil {
				return Config{}, e
			}
		}
	}
	if source.Signature == "" {
		source.Signature = source.Catalog + ".sig"
	}
	source.Signature, e = filepath.Abs(source.Signature)
	if e != nil {
		return Config{}, e
	}
	snapshot, e := trust.Read(source.Catalog, source.Signature, source.Key, time.Now())
	if e != nil {
		return Config{}, e
	}
	// Preserve the same trust checkpoint rules as normal install when reconfiguring.
	store, e := installer.Open(source.Root)
	if e != nil {
		return Config{}, e
	}
	defer store.Close()
	if e = store.CheckTrust(snapshot); e != nil {
		return Config{}, e
	}
	base := filepath.Join(filepath.Dir(configPath), "repositories")
	if e = os.MkdirAll(base, 0700); e != nil {
		return Config{}, e
	}
	stage, e := os.MkdirTemp(base, ".setup-")
	if e != nil {
		return Config{}, e
	}
	defer os.RemoveAll(stage)
	for _, pair := range [][2]string{{source.Catalog, "catalog.json"}, {source.Signature, "catalog.json.sig"}, {source.Key, "public.key"}} {
		b, e := os.ReadFile(pair[0])
		if e != nil {
			return Config{}, e
		}
		if e = os.WriteFile(filepath.Join(stage, pair[1]), b, 0600); e != nil {
			return Config{}, e
		}
	}
	// Re-authenticate the copied bytes, guarding against changed inputs during setup.
	copied, e := trust.Read(filepath.Join(stage, "catalog.json"), filepath.Join(stage, "catalog.json.sig"), filepath.Join(stage, "public.key"), time.Now())
	if e != nil {
		return Config{}, e
	}
	if copied.Digest != snapshot.Digest || copied.Fingerprint != snapshot.Fingerprint {
		return Config{}, fmt.Errorf("setup inputs changed while copying")
	}
	if source.Bundle != "" {
		seen := map[string]bool{}
		for _, p := range snapshot.Catalog.Packages {
			for _, a := range p.Artifacts {
				if a.Filename == "" {
					return Config{}, fmt.Errorf("offline artifact has no filename")
				}
				if seen[a.Filename] {
					continue
				}
				seen[a.Filename] = true
				input, e := os.Open(filepath.Join(source.Bundle, a.Filename))
				if e != nil {
					return Config{}, e
				}
				output, e := os.OpenFile(filepath.Join(stage, a.Filename), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
				if e != nil {
					input.Close()
					return Config{}, e
				}
				hash := sha256.New()
				n, e := io.Copy(io.MultiWriter(output, hash), io.LimitReader(input, installer.MaxDownload+1))
				input.Close()
				ce := output.Close()
				if e != nil {
					return Config{}, e
				}
				if ce != nil {
					return Config{}, ce
				}
				if n > installer.MaxDownload || !bytes.Equal([]byte(hex.EncodeToString(hash.Sum(nil))), []byte(a.SHA256)) {
					return Config{}, fmt.Errorf("setup artifact SHA-256 mismatch: %s", a.Filename)
				}
			}
		}
	}
	// Keep an immutable, unique repository directory for each successful setup.
	repo, e := os.MkdirTemp(base, "repo-")
	if e != nil {
		return Config{}, e
	}
	if e = os.Remove(repo); e != nil {
		return Config{}, e
	}
	if e = os.Rename(stage, repo); e != nil {
		return Config{}, e
	}
	c := Config{Root: source.Root, Catalog: filepath.Join(repo, "catalog.json"), Signature: filepath.Join(repo, "catalog.json.sig"), Key: filepath.Join(repo, "public.key")}
	if source.Bundle != "" {
		c.Bundle = repo
	}
	if e = save(configPath, c); e != nil {
		os.RemoveAll(repo)
		return Config{}, e
	}
	return c, nil
}
