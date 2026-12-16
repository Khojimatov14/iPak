// Package devtools contains iPak's build, bootstrap, release and integration tools.
// It uses only the Go standard library and native macOS build utilities.
package devtools

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

const DefaultRepo = "Khojimatov14/iPak"
const maxAsset int64 = 128 << 20

var repoPattern = regexp.MustCompile(`^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`)
var tagPattern = regexp.MustCompile(`^v[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?$`)
var client = &http.Client{Timeout: 2 * time.Minute, CheckRedirect: func(r *http.Request, via []*http.Request) error {
	if r.URL.Scheme != "https" || len(via) >= 5 {
		return fmt.Errorf("unsafe download redirect")
	}
	return nil
}}

func validRelease(repo, tag string) error {
	if !repoPattern.MatchString(repo) || !tagPattern.MatchString(tag) {
		return fmt.Errorf("invalid repository or version tag")
	}
	return nil
}
func digest(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }
func fileDigest(p string) (string, error) {
	f, e := os.Open(p)
	if e != nil {
		return "", e
	}
	defer f.Close()
	h := sha256.New()
	if _, e = io.Copy(h, f); e != nil {
		return "", e
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
func get(ctx context.Context, c *http.Client, u string, limit int64) ([]byte, error) {
	parsed, e := url.Parse(u)
	if e != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil {
		return nil, fmt.Errorf("HTTPS URL required")
	}
	req, e := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if e != nil {
		return nil, e
	}
	req.Header.Set("User-Agent", "iPak-tools")
	res, e := c.Do(req)
	if e != nil {
		return nil, e
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("download HTTP %d: %s", res.StatusCode, parsed.Path)
	}
	b, e := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if e == nil && int64(len(b)) > limit {
		e = fmt.Errorf("asset exceeds size limit")
	}
	return b, e
}
func atomicWrite(path string, b []byte, mode os.FileMode) error {
	if e := os.MkdirAll(filepath.Dir(path), 0755); e != nil {
		return e
	}
	f, e := os.CreateTemp(filepath.Dir(path), ".ipak-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if e = f.Chmod(mode); e == nil {
		_, e = f.Write(b)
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
func copyFile(from, to string, mode os.FileMode) error {
	b, e := os.ReadFile(from)
	if e != nil {
		return e
	}
	return atomicWrite(to, b, mode)
}
func writeJSON(p string, v any) error {
	b, e := json.MarshalIndent(v, "", "  ")
	if e != nil {
		return e
	}
	return atomicWrite(p, append(b, '\n'), 0644)
}
func abs(p string) (string, error) { return filepath.Abs(p) }
func command(ctx context.Context, dir string, env []string, args ...string) (string, error) {
	name, err := resolveCommand(args[0], dir, env)
	if err != nil {
		return "", err
	}
	cmd := exec.CommandContext(ctx, name, args[1:]...)
	cmd.Dir = dir
	if env != nil {
		cmd.Env = env
	}
	out, e := cmd.CombinedOutput()
	if e != nil {
		return "", fmt.Errorf("%s failed: %w\n%s", filepath.Base(args[0]), e, out)
	}
	return string(out), nil
}
func envSet(env []string, key, value string) []string {
	out := make([]string, 0, len(env)+1)
	for _, v := range env {
		if !strings.HasPrefix(v, key+"=") {
			out = append(out, v)
		}
	}
	return append(out, key+"="+value)
}
func sortedKeys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
func removeIfPresent(path string) error {
	e := os.Remove(path)
	if os.IsNotExist(e) {
		return nil
	}
	return e
}

func resolveCommand(name, dir string, env []string) (string, error) {
	if env == nil || strings.ContainsRune(name, os.PathSeparator) {
		return name, nil
	}
	for _, value := range env {
		if paths, ok := strings.CutPrefix(value, "PATH="); ok {
			if dir == "" {
				var e error
				dir, e = os.Getwd()
				if e != nil {
					return "", e
				}
			}
			for _, entry := range filepath.SplitList(paths) {
				p := filepath.Join(entry, name)
				if !filepath.IsAbs(p) {
					p = filepath.Join(dir, p)
				}
				if st, e := os.Stat(p); e == nil && st.Mode().IsRegular() && st.Mode()&0111 != 0 {
					return p, nil
				}
			}
			return "", fmt.Errorf("command %s not found in child PATH", name)
		}
	}
	return name, nil
}
