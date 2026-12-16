package catalog

import (
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

type Catalog struct {
	SchemaVersion int       `json:"schema_version"`
	Sequence      int64     `json:"sequence,omitempty"`
	Expires       time.Time `json:"expires,omitempty"`
	Packages      []Package `json:"packages"`
}
type Package struct {
	Name         string     `json:"name"`
	Version      string     `json:"version"`
	Summary      string     `json:"summary"`
	License      string     `json:"license"`
	Dependencies []string   `json:"dependencies"`
	Artifacts    []Artifact `json:"artifacts"`
	Commands     []string   `json:"commands"`
}
type Artifact struct {
	OS       string `json:"os"`
	Arch     string `json:"arch"`
	MinMacOS string `json:"min_macos"`
	URL      string `json:"url"`
	SHA256   string `json:"sha256"`
	Filename string `json:"filename,omitempty"`
}

var namePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9+._-]*$`)

func Load(path string) (Catalog, error) {
	f, err := os.Open(path)
	if err != nil {
		return Catalog{}, err
	}
	defer f.Close()
	return Decode(f)
}
func Decode(r io.Reader) (Catalog, error) {
	var c Catalog
	d := json.NewDecoder(r)
	d.DisallowUnknownFields()
	if err := d.Decode(&c); err != nil {
		return c, err
	}
	var extra any
	if err := d.Decode(&extra); err != io.EOF {
		return c, fmt.Errorf("catalog must contain exactly one JSON object")
	}
	return c, c.Validate()
}
func (c Catalog) Validate() error {
	if c.SchemaVersion != 1 {
		return fmt.Errorf("unsupported catalog schema %d", c.SchemaVersion)
	}
	seen := map[string]bool{}
	for _, p := range c.Packages {
		if !ValidName(p.Name) || !ValidName(p.Version) || p.License == "" {
			return fmt.Errorf("invalid package metadata: %q", p.Name)
		}
		if seen[p.Name] {
			return fmt.Errorf("duplicate package: %s", p.Name)
		}
		seen[p.Name] = true
		platforms := map[string]bool{}
		for _, command := range p.Commands {
			if !ValidName(command) {
				return fmt.Errorf("invalid command %q", command)
			}
		}
		for _, a := range p.Artifacts {
			key := a.OS + "/" + a.Arch
			if a.OS != "darwin" || (a.Arch != "amd64" && a.Arch != "arm64") || a.MinMacOS == "" || platforms[key] {
				return fmt.Errorf("invalid or duplicate platform for %s", p.Name)
			}
			platforms[key] = true
			if a.Filename != "" && (!ValidName(a.Filename) || !strings.HasSuffix(a.Filename, ".tar.gz")) {
				return fmt.Errorf("invalid artifact filename")
			}
			u, err := url.Parse(a.URL)
			if (a.URL == "" && a.Filename == "") || (a.URL != "" && (err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil)) {
				return fmt.Errorf("invalid HTTPS artifact URL for %s", p.Name)
			}
			h, err := hex.DecodeString(a.SHA256)
			if err != nil || len(h) != 32 || a.SHA256 != strings.ToLower(a.SHA256) {
				return fmt.Errorf("invalid SHA-256 for %s", p.Name)
			}
		}
	}
	for _, p := range c.Packages {
		for _, dep := range p.Dependencies {
			if !seen[dep] {
				return fmt.Errorf("unknown dependency %s for %s", dep, p.Name)
			}
		}
	}
	return nil
}
func (c Catalog) Search(query string) []Package {
	result := []Package{}
	query = strings.ToLower(query)
	for _, p := range c.Packages {
		if strings.Contains(strings.ToLower(p.Name+" "+p.Summary), query) {
			result = append(result, p)
		}
	}
	return result
}

func ValidName(s string) bool {
	return len(s) <= 128 && s != "." && s != ".." && namePattern.MatchString(s)
}
