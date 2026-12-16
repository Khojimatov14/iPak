package devtools

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

func ReleaseManifest(dir, repo, tag string, sequence int64) error {
	if e := validRelease(repo, tag); e != nil {
		return e
	}
	c, e := catalog.Load(filepath.Join(dir, "catalog.json"))
	if e != nil {
		return e
	}
	if sequence <= c.Sequence {
		return fmt.Errorf("release sequence must exceed build catalog sequence")
	}
	for i := range c.Packages {
		for j := range c.Packages[i].Artifacts {
			a := &c.Packages[i].Artifacts[j]
			if a.Filename == "" {
				return fmt.Errorf("missing artifact filename")
			}
			got, e := fileDigest(filepath.Join(dir, a.Filename))
			if e != nil {
				return e
			}
			if got != a.SHA256 {
				return fmt.Errorf("artifact SHA-256 mismatch: %s", a.Filename)
			}
			a.URL = "https://github.com/" + repo + "/releases/download/" + tag + "/" + a.Filename
		}
	}
	c.Sequence = sequence
	c.Expires = time.Now().UTC().Add(30 * 24 * time.Hour)
	if e = removeIfPresent(filepath.Join(dir, "catalog.json.sig")); e != nil {
		return e
	}
	return writeJSON(filepath.Join(dir, "catalog.json"), c)
}
func releaseAssets(dir string) ([]string, error) {
	c, e := catalog.Load(filepath.Join(dir, "catalog.json"))
	if e != nil {
		return nil, e
	}
	names := map[string]bool{}
	for _, n := range []string{"catalog.json", "catalog.json.sig", "public.key", "PREVIEW.md", "ipak-darwin-amd64", "ipak-darwin-arm64"} {
		names[n] = true
	}
	for _, p := range c.Packages {
		for _, a := range p.Artifacts {
			if !safeAsset(a.Filename) {
				return nil, fmt.Errorf("unsafe or missing filename")
			}
			names[a.Filename] = true
		}
	}
	return sortedKeys(names), nil
}
func safeAsset(s string) bool {
	return s != "" && s != "." && s != ".." && filepath.IsLocal(s) && filepath.Base(s) == s && !strings.ContainsAny(s, "\\\r\n\t ")
}
func Checksums(dir string) error {
	names, e := releaseAssets(dir)
	if e != nil {
		return e
	}
	var b strings.Builder
	for _, name := range names {
		hash, e := fileDigest(filepath.Join(dir, name))
		if e != nil {
			return e
		}
		fmt.Fprintf(&b, "%s  %s\n", hash, name)
	}
	return atomicWrite(filepath.Join(dir, "SHA256SUMS"), []byte(b.String()), 0644)
}
func parseChecksums(b []byte) (map[string]string, error) {
	out := map[string]string{}
	for _, line := range strings.Split(string(b), "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) != 2 || !safeAsset(fields[1]) || !regexp.MustCompile(`^[0-9a-f]{64}$`).MatchString(fields[0]) {
			return nil, fmt.Errorf("malformed checksum manifest")
		}
		if _, ok := out[fields[1]]; ok {
			return nil, fmt.Errorf("duplicate checksum entry")
		}
		out[fields[1]] = fields[0]
	}
	return out, nil
}
func githubToken(ctx context.Context) (string, error) {
	for _, k := range []string{"GH_TOKEN", "GITHUB_TOKEN"} {
		if v := os.Getenv(k); v != "" {
			return v, nil
		}
	}
	cmd := exec.CommandContext(ctx, "git", "credential", "fill")
	cmd.Env = envSet(os.Environ(), "GIT_TERMINAL_PROMPT", "0")
	cmd.Stdin = strings.NewReader("protocol=https\nhost=github.com\n\n")
	b, e := cmd.Output()
	if e != nil {
		return "", fmt.Errorf("noninteractive GitHub authentication unavailable: %w", e)
	}
	for _, line := range strings.Split(string(b), "\n") {
		if v, ok := strings.CutPrefix(line, "password="); ok && v != "" {
			return v, nil
		}
	}
	return "", fmt.Errorf("GitHub authentication required")
}

type githubAPI struct {
	base, token string
	client      *http.Client
}

func (g githubAPI) request(ctx context.Context, method, u, contentType string, b []byte) ([]byte, error) {
	parsed, e := url.Parse(u)
	base, e2 := url.Parse(g.base)
	if e != nil || e2 != nil || parsed.Scheme != "https" || (parsed.Host != base.Host && parsed.Host != "uploads.github.com") {
		return nil, fmt.Errorf("untrusted GitHub API destination")
	}
	req, e := http.NewRequestWithContext(ctx, method, u, bytes.NewReader(b))
	if e != nil {
		return nil, e
	}
	req.Header.Set("Authorization", "Bearer "+g.token)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "iPak-release")
	req.Header.Set("Content-Type", contentType)
	res, e := g.client.Do(req)
	if e != nil {
		return nil, e
	}
	defer res.Body.Close()
	out, e := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if e != nil {
		return nil, e
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, fmt.Errorf("GitHub API HTTP %d (%s %s)", res.StatusCode, method, parsed.Path)
	}
	return out, nil
}
func (g githubAPI) json(ctx context.Context, method, path string, value any) ([]byte, error) {
	var b []byte
	var e error
	if value != nil {
		b, e = json.Marshal(value)
		if e != nil {
			return nil, e
		}
	}
	return g.request(ctx, method, g.base+path, "application/json", b)
}

// GitHubRequest supports maintenance automation without persisting or printing credentials.
func GitHubRequest(ctx context.Context, method, path string, value any) ([]byte, error) {
	if !strings.HasPrefix(path, "/") {
		return nil, fmt.Errorf("API path must start with /")
	}
	token, e := githubToken(ctx)
	if e != nil {
		return nil, e
	}
	return (githubAPI{base: "https://api.github.com", token: token, client: client}).json(ctx, method, path, value)
}
func Publish(ctx context.Context, dir, repo, tag, commit, notes string, prerelease bool) error {
	if e := validRelease(repo, tag); e != nil {
		return e
	}
	if !regexp.MustCompile(`^[0-9a-f]{40}$`).MatchString(commit) {
		return fmt.Errorf("full commit SHA required")
	}
	token, e := githubToken(ctx)
	if e != nil {
		return e
	}
	return publish(ctx, githubAPI{base: "https://api.github.com", token: token, client: client}, dir, repo, tag, commit, notes, prerelease)
}
func publish(ctx context.Context, g githubAPI, dir, repo, tag, commit, notes string, prerelease bool) error {
	names, e := releaseAssets(dir)
	if e != nil {
		return e
	}
	b, e := os.ReadFile(filepath.Join(dir, "SHA256SUMS"))
	if e != nil {
		return e
	}
	sums, e := parseChecksums(b)
	if e != nil {
		return e
	}
	for _, n := range names {
		got, e := fileDigest(filepath.Join(dir, n))
		if e != nil {
			return e
		}
		if got != sums[n] {
			return fmt.Errorf("release checksum mismatch: %s", n)
		}
	}
	names = append(names, "SHA256SUMS")
	sort.Strings(names)
	body, e := os.ReadFile(notes)
	if e != nil {
		return e
	}
	c, e := catalog.Load(filepath.Join(dir, "catalog.json"))
	if e != nil {
		return e
	}
	for _, p := range c.Packages {
		for _, a := range p.Artifacts {
			if a.URL != "https://github.com/"+repo+"/releases/download/"+tag+"/"+a.Filename {
				return fmt.Errorf("catalog URL does not match target release")
			}
		}
	}
	path := "/repos/" + repo + "/releases"
	b, e = g.json(ctx, "POST", path, map[string]any{"tag_name": tag, "target_commitish": commit, "name": "iPak " + tag, "body": string(body), "draft": true, "prerelease": prerelease})
	if e != nil {
		return e
	}
	var release struct {
		ID     int64  `json:"id"`
		HTML   string `json:"html_url"`
		Upload string `json:"upload_url"`
	}
	if e = json.Unmarshal(b, &release); e != nil {
		return e
	}
	if release.ID < 1 || release.Upload == "" {
		return fmt.Errorf("invalid draft release response")
	}
	fmt.Println("Created draft:", release.HTML)
	upload := strings.Split(release.Upload, "{")[0]
	for _, n := range names {
		b, e = os.ReadFile(filepath.Join(dir, n))
		if e != nil {
			return e
		}
		_, e = g.request(ctx, "POST", upload+"?"+url.Values{"name": {n}}.Encode(), "application/octet-stream", b)
		if e != nil {
			return fmt.Errorf("upload %s failed; draft retained: %w", n, e)
		}
		fmt.Println("Uploaded:", n)
	}
	b, e = g.json(ctx, "PATCH", path+"/"+strconv.FormatInt(release.ID, 10), map[string]bool{"draft": false})
	if e != nil {
		return e
	}
	if e = json.Unmarshal(b, &release); e != nil {
		return e
	}
	fmt.Println("Published:", release.HTML)
	return nil
}
