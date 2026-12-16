package devtools

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

func Smoke(ctx context.Context, cli, bundle string) error {
	var e error
	cli, e = abs(cli)
	if e != nil {
		return e
	}
	bundle, e = abs(bundle)
	if e != nil {
		return e
	}
	p, e := os.MkdirTemp("", "ipak-smoke-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(p)
	pub, priv, e := ed25519.GenerateKey(rand.Reader)
	if e != nil {
		return e
	}
	b, e := os.ReadFile(filepath.Join(bundle, "catalog.json"))
	if e != nil {
		return e
	}
	key := filepath.Join(p, "public.key")
	signature := filepath.Join(p, "catalog.sig")
	if e = atomicWrite(key, []byte(hex.EncodeToString(pub)), 0600); e != nil {
		return e
	}
	if e = atomicWrite(signature, []byte(hex.EncodeToString(ed25519.Sign(priv, b))), 0600); e != nil {
		return e
	}
	return smokeCycle(ctx, cli, filepath.Join(bundle, "catalog.json"), signature, key, bundle, p, false)
}
func SmokeRelease(ctx context.Context, repo, tag, key string) error {
	if key == "" {
		return fmt.Errorf("explicit --key required")
	}
	key, e := abs(key)
	if e != nil {
		return e
	}
	p, e := os.MkdirTemp("", "ipak-published-smoke-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(p)
	cli, e := downloadRelease(ctx, repo, tag, key, p)
	if e != nil {
		return e
	}
	return smokeCycle(ctx, cli, filepath.Join(p, "catalog.json"), filepath.Join(p, "catalog.json.sig"), key, "", p, true)
}
func smokeCycle(ctx context.Context, cli, catalog, signature, key, bundle, p string, online bool) error {
	other := filepath.Join(p, "unrelated")
	if e := os.Mkdir(other, 0755); e != nil {
		return e
	}
	root := filepath.Join(p, "root")
	env := envSet(os.Environ(), "IPAK_CONFIG", filepath.Join(p, "config/config.json"))
	run := func(args ...string) (string, error) { return command(ctx, other, env, args...) }
	rootFlag := []string{"--root", root}
	install := []string{cli, "install", "--root", root, "--key", key, "--catalog", catalog, "--signature", signature, "--bundle", bundle}
	for _, dry := range []bool{true, false} {
		args := append([]string{}, install...)
		if dry {
			args = append(args, "--dry-run")
		}
		args = append(args, "jq", "ripgrep", "tree")
		out, e := run(args...)
		if e != nil {
			return e
		}
		fmt.Print(out)
	}
	sample := filepath.Join(p, "sample")
	if e := os.Mkdir(sample, 0755); e != nil {
		return e
	}
	if e := os.WriteFile(filepath.Join(sample, "hello.txt"), []byte("iPak smoke test\n"), 0644); e != nil {
		return e
	}
	check := func(names []string) error {
		for _, test := range []struct {
			args []string
			want string
		}{{[]string{names[0], "-n", "1 + 2"}, "3"}, {[]string{names[1], "iPak", sample}, "iPak smoke test"}, {[]string{names[2], "--noreport", sample}, "hello.txt"}} {
			out, e := run(test.args...)
			if e != nil {
				return e
			}
			if !strings.Contains(out, test.want) {
				return fmt.Errorf("unexpected native command output: %s", out)
			}
		}
		return nil
	}
	if e := check([]string{filepath.Join(root, "bin/jq"), filepath.Join(root, "bin/rg"), filepath.Join(root, "bin/tree")}); e != nil {
		return e
	}
	if online {
		entries, e := os.ReadDir(filepath.Join(root, "cache"))
		if e != nil {
			return e
		}
		if len(entries) != 3 {
			return fmt.Errorf("fresh-cache online install did not download three artifacts")
		}
	}
	out, e := run(append([]string{cli, "doctor"}, rootFlag...)...)
	if e != nil {
		return e
	}
	fmt.Print(out)
	out, e = run(append([]string{cli, "list"}, rootFlag...)...)
	if e != nil {
		return e
	}
	if len(strings.Split(strings.TrimSpace(out), "\n")) != 3 {
		return fmt.Errorf("expected three installed packages")
	}
	if _, e = run(cli, "remove", "--root", root, "jq", "ripgrep", "tree"); e != nil {
		return e
	}
	out, e = run(cli, "list", "--root", root)
	if e != nil {
		return e
	}
	if strings.TrimSpace(out) != "" {
		return fmt.Errorf("remove left active packages")
	}
	setup := []string{cli, "setup", "--root", root, "--catalog", catalog, "--signature", signature, "--key", key}
	if bundle != "" {
		setup = append(setup, "--bundle", bundle)
	}
	if _, e = run(setup...); e != nil {
		return e
	}
	tools := filepath.Join(p, "tools")
	if e = os.Mkdir(tools, 0755); e != nil {
		return e
	}
	if e = os.Symlink(cli, filepath.Join(tools, "ipak")); e != nil {
		return e
	}
	env = envSet(env, "PATH", tools+string(os.PathListSeparator)+filepath.Join(root, "bin")+string(os.PathListSeparator)+os.Getenv("PATH"))
	if _, e = run("ipak", "install", "jq", "ripgrep", "tree"); e != nil {
		return e
	}
	if e = check([]string{"jq", "rg", "tree"}); e != nil {
		return e
	}
	if _, e = run("ipak", "remove", "jq", "ripgrep", "tree"); e != nil {
		return e
	}
	out, e = run("ipak", "list")
	if e != nil {
		return e
	}
	if strings.TrimSpace(out) != "" {
		return fmt.Errorf("configured remove left packages")
	}
	fmt.Println("Native install/execute/remove and configured plain-command smoke PASSED")
	return nil
}
