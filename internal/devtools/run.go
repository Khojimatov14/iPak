package devtools

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
)

func Run(ctx context.Context, args []string) error {
	if len(args) == 0 {
		fmt.Println("Usage: ipak-tool <prepare|install-user|install-release|release-manifest|checksums|github-release|smoke|smoke-release> [flags]")
		return nil
	}
	f := flag.NewFlagSet(args[0], flag.ContinueOnError)
	switch args[0] {
	case "prepare":
		project := f.String("project", ".", "Project containing recipes")
		cache := f.String("cache", "build/downloads", "Pinned download cache")
		out := f.String("out", "dist", "Output directory")
		sequence := f.Int64("sequence", 0, "New positive catalog sequence (required)")
		if e := parse(f, args[1:]); e != nil {
			return e
		}
		return Prepare(ctx, *project, *cache, *out, *sequence)
	case "release-manifest":
		dir := f.String("dir", "dist", "Release directory")
		repo := f.String("repo", DefaultRepo, "GitHub repository")
		tag := f.String("tag", "", "Version tag")
		seq := f.Int64("sequence", 0, "New sequence")
		if e := parse(f, args[1:]); e != nil {
			return e
		}
		return ReleaseManifest(*dir, *repo, *tag, *seq)
	case "checksums":
		dir := f.String("dir", "dist", "Release directory")
		if e := parse(f, args[1:]); e != nil {
			return e
		}
		return Checksums(*dir)
	case "github-release":
		dir := f.String("dir", "dist", "Release directory")
		repo := f.String("repo", DefaultRepo, "GitHub repository")
		tag := f.String("tag", "", "New version tag")
		commit := f.String("commit", "", "Source commit SHA")
		notes := f.String("notes", "docs/RELEASE-NOTES.md", "Release notes")
		pre := f.Bool("prerelease", false, "Publish as prerelease")
		if e := parse(f, args[1:]); e != nil {
			return e
		}
		return Publish(ctx, *dir, *repo, *tag, *commit, *notes, *pre)
	case "install-user", "install-release":
		home, e := os.UserHomeDir()
		if e != nil {
			return e
		}
		cli := f.String("cli", "bin/ipak", "Already-built CLI")
		key := f.String("key", "", "Explicit trusted public key (required)")
		cat := f.String("catalog", "dist/catalog.json", "Signed catalog")
		bundle := f.String("bundle", "dist", "Offline bundle")
		online := f.Bool("online", false, "Use signed HTTPS artifact URLs")
		root := f.String("root", filepath.Join(home, ".local/share/ipak"), "Package storage")
		bin := f.String("bin-dir", filepath.Join(home, ".local/bin"), "CLI install directory")
		shell := f.String("shell-file", filepath.Join(home, ".zshrc"), "Shell PATH configuration")
		var repo, tag *string
		if args[0] == "install-release" {
			repo = f.String("repo", DefaultRepo, "GitHub repository")
			tag = f.String("tag", "", "Published version tag")
		}
		if e := parse(f, args[1:]); e != nil {
			return e
		}
		options := UserInstall{CLI: *cli, Key: *key, Catalog: *cat, Bundle: *bundle, Online: *online, Root: *root, BinDir: *bin, Shell: *shell}
		if args[0] == "install-release" {
			return InstallRelease(ctx, *repo, *tag, options)
		}
		return InstallUser(ctx, options)
	case "smoke":
		cli := f.String("cli", "bin/ipak", "CLI to test")
		bundle := f.String("bundle", "dist", "Unsigned/signed local bundle")
		if e := parse(f, args[1:]); e != nil {
			return e
		}
		return Smoke(ctx, *cli, *bundle)
	case "smoke-release":
		repo := f.String("repo", DefaultRepo, "GitHub repository")
		tag := f.String("tag", "", "Published tag")
		key := f.String("key", "", "Trusted public key")
		if e := parse(f, args[1:]); e != nil {
			return e
		}
		return SmokeRelease(ctx, *repo, *tag, *key)
	default:
		return fmt.Errorf("unknown tool %q", args[0])
	}
}
func parse(f *flag.FlagSet, args []string) error {
	if e := f.Parse(args); e != nil {
		return e
	}
	if f.NArg() != 0 {
		return fmt.Errorf("unexpected positional arguments")
	}
	return nil
}
