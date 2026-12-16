package devtools

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/config"
	"github.com/Khojimatov14/iPak/internal/platform"
	"github.com/Khojimatov14/iPak/internal/trust"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const shellStart = "# >>> iPak >>>"
const shellEnd = "# <<< iPak <<<"

type UserInstall struct {
	CLI, Key, Catalog, Bundle, Root, BinDir, Shell string
	Online                                         bool
}
type receipt struct {
	Path   string `json:"binary_path"`
	SHA256 string `json:"binary_sha256"`
}

func shellQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", "'\\''") + "'" }
func shellBlock(original, bin, root string) (string, error) {
	a, b := strings.Count(original, shellStart), strings.Count(original, shellEnd)
	if a != b || a > 1 {
		return "", fmt.Errorf("incomplete or duplicate iPak PATH block")
	}
	block := shellStart + "\nexport PATH=" + shellQuote(bin) + ":" + shellQuote(filepath.Join(root, "bin")) + ":\"$PATH\"\n" + shellEnd
	if a == 1 {
		start, end := strings.Index(original, shellStart), strings.Index(original, shellEnd)
		if end < start {
			return "", fmt.Errorf("invalid iPak PATH markers")
		}
		return original[:start] + block + original[end+len(shellEnd):], nil
	}
	if original != "" && !strings.HasSuffix(original, "\n") {
		original += "\n"
	}
	return original + "\n" + block + "\n", nil
}
func InstallUser(ctx context.Context, o UserInstall) error {
	if o.Key == "" {
		return fmt.Errorf("explicit --key required")
	}
	if e := ctx.Err(); e != nil {
		return e
	}
	for _, p := range []*string{&o.CLI, &o.Key, &o.Catalog, &o.Root, &o.BinDir, &o.Shell} {
		if *p == "" {
			return fmt.Errorf("missing installation path")
		}
		var e error
		*p, e = abs(*p)
		if e != nil {
			return e
		}
	}
	if !o.Online {
		if o.Bundle == "" {
			return fmt.Errorf("offline bundle required")
		}
		var e error
		o.Bundle, e = abs(o.Bundle)
		if e != nil {
			return e
		}
	}
	configPath, e := config.Path()
	if e != nil {
		return e
	}
	target := filepath.Join(o.BinDir, "ipak")
	receiptPath := filepath.Join(filepath.Dir(configPath), "installation.json")
	var rec receipt
	if b, e := os.ReadFile(receiptPath); e == nil {
		if e = json.Unmarshal(b, &rec); e != nil {
			return e
		}
	} else if !os.IsNotExist(e) {
		return e
	}
	cliBytes, e := os.ReadFile(o.CLI)
	if e != nil {
		return e
	}
	newHash := digest(cliBytes)
	if st, e := os.Lstat(target); e == nil {
		if !st.Mode().IsRegular() {
			return fmt.Errorf("refusing to replace unmanaged/non-regular CLI: %s", target)
		}
		oldHash, e := fileDigest(target)
		if e != nil {
			return e
		}
		if oldHash != newHash && (rec.Path != target || rec.SHA256 != oldHash) {
			return fmt.Errorf("existing CLI is not managed by this installer")
		}
	} else if !os.IsNotExist(e) {
		return e
	}
	original, e := os.ReadFile(o.Shell)
	if e != nil && !os.IsNotExist(e) {
		return e
	}
	updated, e := shellBlock(string(original), o.BinDir, o.Root)
	if e != nil {
		return e
	}
	mode := os.FileMode(0644)
	if st, e := os.Lstat(o.Shell); e == nil {
		if !st.Mode().IsRegular() {
			return fmt.Errorf("shell config must be an ordinary file")
		}
		mode = st.Mode().Perm()
	} else if !os.IsNotExist(e) {
		return e
	}
	bundle := o.Bundle
	if o.Online {
		bundle = ""
	}
	saved, e := config.Configure(configPath, config.Config{Root: o.Root, Catalog: o.Catalog, Key: o.Key, Bundle: bundle})
	if e != nil {
		return e
	}
	if e = atomicWrite(target, cliBytes, 0755); e != nil {
		return e
	}
	b, e := json.MarshalIndent(receipt{Path: target, SHA256: newHash}, "", "  ")
	if e != nil {
		return e
	}
	if e = atomicWrite(receiptPath, append(b, '\n'), 0600); e != nil {
		return e
	}
	if updated != string(original) {
		if len(original) > 0 {
			if e = atomicWrite(filepath.Join(filepath.Dir(configPath), "shell-before-ipak.txt"), original, 0600); e != nil {
				return e
			}
		}
		// Only touch the explicitly selected shell file, not temporary files in $HOME.
		f, e := os.OpenFile(o.Shell, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, mode)
		if e != nil {
			return e
		}
		_, e = f.WriteString(updated)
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
	}
	fmt.Println("Configured:", configPath)
	fmt.Println("Installed:", target)
	fmt.Println("Commands:", filepath.Join(saved.Root, "bin"))
	fmt.Println("Open a new terminal, or run: source " + shellQuote(o.Shell))
	return nil
}
func downloadRelease(ctx context.Context, repo, tag, key, dir string) (string, error) {
	if e := validRelease(repo, tag); e != nil {
		return "", e
	}
	if key == "" {
		return "", fmt.Errorf("explicit --key required")
	}
	p, e := platform.Detect()
	if e != nil {
		return "", e
	}
	binary := "ipak-darwin-" + p.Arch
	base := "https://github.com/" + repo + "/releases/download/" + tag + "/"
	for _, name := range []string{"SHA256SUMS", "catalog.json", "catalog.json.sig", binary} {
		b, e := get(ctx, client, base+name, 64<<20)
		if e != nil {
			return "", e
		}
		if e = atomicWrite(filepath.Join(dir, name), b, 0600); e != nil {
			return "", e
		}
	}
	b, e := os.ReadFile(filepath.Join(dir, "SHA256SUMS"))
	if e != nil {
		return "", e
	}
	sums, e := parseChecksums(b)
	if e != nil {
		return "", e
	}
	for _, name := range []string{binary, "catalog.json", "catalog.json.sig"} {
		got, e := fileDigest(filepath.Join(dir, name))
		if e != nil {
			return "", e
		}
		if got != sums[name] {
			return "", fmt.Errorf("release checksum mismatch: %s", name)
		}
	}
	if _, e = trust.Read(filepath.Join(dir, "catalog.json"), filepath.Join(dir, "catalog.json.sig"), key, time.Now()); e != nil {
		return "", e
	}
	binary = filepath.Join(dir, binary)
	return binary, os.Chmod(binary, 0755)
}
func InstallRelease(ctx context.Context, repo, tag string, o UserInstall) error {
	key, e := abs(o.Key)
	if e != nil {
		return e
	}
	if o.Key == "" {
		return fmt.Errorf("explicit --key required")
	}
	o.Key = key
	dir, e := os.MkdirTemp("", "ipak-release-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(dir)
	o.CLI, e = downloadRelease(ctx, repo, tag, o.Key, dir)
	if e != nil {
		return e
	}
	o.Catalog = filepath.Join(dir, "catalog.json")
	o.Online = true
	return InstallUser(ctx, o)
}
