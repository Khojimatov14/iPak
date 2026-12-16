package main

import (
	"context"
	"flag"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"github.com/Khojimatov14/iPak/internal/config"
	"github.com/Khojimatov14/iPak/internal/installer"
	"github.com/Khojimatov14/iPak/internal/platform"
	"github.com/Khojimatov14/iPak/internal/trust"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
)

const version = "0.3.0-dev"

func run(args []string) error {
	if len(args) == 0 {
		fmt.Println("iPak — macOS package manager\nCommands: version, platform, search, info, install, list, remove, doctor, setup\nUse ipak COMMAND -h for flags. Flags must precede package names.")
		return nil
	}
	if args[0] == "version" {
		fmt.Println(version)
		return nil
	}
	if args[0] == "platform" {
		p, e := platform.Detect()
		if e != nil {
			fmt.Printf("%s/%s\n", runtime.GOOS, runtime.GOARCH)
			return e
		}
		fmt.Printf("%s/%s macOS %s\n", p.OS, p.Arch, p.Version)
		return nil
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	if cfg.Root == "" {
		cfg.Root = filepath.Join(home, ".local/share/ipak")
	}
	fs := flag.NewFlagSet(args[0], flag.ContinueOnError)
	switch args[0] {
	case "setup":
		root := fs.String("root", cfg.Root, "Storage root")
		path := fs.String("catalog", "", "Signed source catalog path (required)")
		sig := fs.String("signature", "", "Signature path (default CATALOG.sig)")
		key := fs.String("key", "", "Explicitly trusted public key (required)")
		bundle := fs.String("bundle", "", "Source offline bundle to copy into user storage")
		if e := fs.Parse(args[1:]); e != nil {
			return e
		}
		if fs.NArg() != 0 {
			return fmt.Errorf("setup does not accept package names")
		}
		configPath, e := config.Path()
		if e != nil {
			return e
		}
		saved, e := config.Configure(configPath, config.Config{Root: *root, Catalog: *path, Signature: *sig, Key: *key, Bundle: *bundle})
		if e != nil {
			return e
		}
		fmt.Println("Configured:", configPath)
		fmt.Println("Commands:", filepath.Join(saved.Root, "bin"))
		return nil
	case "search", "info":
		displayCatalog := cfg.Catalog
		if displayCatalog == "" {
			displayCatalog = "catalog/index.json"
		}
		path := fs.String("catalog", displayCatalog, "Local catalog (display only; not authenticated)")
		if e := fs.Parse(args[1:]); e != nil {
			return e
		}
		if fs.NArg() != 1 {
			return fmt.Errorf("%s requires one query/name", args[0])
		}
		c, e := catalog.Load(*path)
		if e != nil {
			return e
		}
		if args[0] == "search" {
			for _, p := range c.Search(fs.Arg(0)) {
				fmt.Printf("%s\t%s\t%s\n", p.Name, p.Version, p.Summary)
			}
			return nil
		}
		for _, p := range c.Packages {
			if p.Name == fs.Arg(0) {
				fmt.Printf("%s %s\n%s\nLicense: %s\nCommands: %v\n", p.Name, p.Version, p.Summary, p.License, p.Commands)
				for _, a := range p.Artifacts {
					fmt.Printf("  %s/%s macOS %s+ %s\n", a.OS, a.Arch, a.MinMacOS, a.SHA256)
				}
				return nil
			}
		}
		return fmt.Errorf("package not found")
	case "install", "list", "remove", "doctor":
		var e error
		root := fs.String("root", cfg.Root, "iPak storage root; commands are available under ROOT/bin")
		var path, sig, key, bundle *string
		var dry *bool
		if args[0] == "install" {
			installCatalog := cfg.Catalog
			if installCatalog == "" {
				installCatalog = "dist/catalog.json"
			}
			path = fs.String("catalog", installCatalog, "Signed catalog path")
			sig = fs.String("signature", cfg.Signature, "Detached catalog signature (default CATALOG.sig)")
			key = fs.String("key", cfg.Key, "Explicitly trusted Ed25519 public key file (required)")
			bundle = fs.String("bundle", cfg.Bundle, "Offline artifact directory; otherwise use signed HTTPS URLs")
			dry = fs.Bool("dry-run", false, "Verify trust and print plan without fetching or installing")
		}
		if e = fs.Parse(args[1:]); e != nil {
			return e
		}
		if (args[0] == "install" || args[0] == "remove") && fs.NArg() == 0 {
			return fmt.Errorf("at least one package name is required")
		}
		if (args[0] == "list" || args[0] == "doctor") && fs.NArg() != 0 {
			return fmt.Errorf("unexpected positional argument")
		}
		var snap trust.Snapshot
		var plan []installer.Item
		if args[0] == "install" {
			if *key == "" {
				return fmt.Errorf("run ipak setup with an explicitly trusted --key first, or provide --key for this install")
			}
			catalogOverride := false
			signatureOverride := false
			fs.Visit(func(f *flag.Flag) {
				if f.Name == "catalog" {
					catalogOverride = true
				}
				if f.Name == "signature" {
					signatureOverride = true
				}
			})
			if (catalogOverride && !signatureOverride) || *sig == "" {
				*sig = *path + ".sig"
			}
			snap, e = trust.Read(*path, *sig, *key, time.Now())
			if e != nil {
				return e
			}
			p, err := platform.Detect()
			if err != nil {
				return err
			}
			plan, e = installer.Plan(snap.Catalog, fs.Args(), p)
			if e != nil {
				return e
			}
			for _, item := range plan {
				fmt.Printf("%s %s %s/%s\n", item.Package.Name, item.Package.Version, item.Artifact.OS, item.Artifact.Arch)
			}
		}
		s, e := installer.Open(*root)
		if e != nil {
			return e
		}
		defer s.Close()
		switch args[0] {
		case "list":
			for _, r := range s.Records() {
				fmt.Printf("%s\t%s\t%s\n", r.Name, r.Version, r.Arch)
			}
		case "doctor":
			if e = s.Check(); e != nil {
				return e
			}
			fmt.Println("Active package links and executable architectures are valid.")
		case "remove":
			if e = s.Remove(fs.Args()); e != nil {
				return e
			}
			fmt.Println("Removed:", fs.Args())
		case "install":
			if e = s.CheckTrust(snap); e != nil {
				return e
			}
			if e = s.CheckPlan(plan); e != nil {
				return e
			}
			if *dry {
				fmt.Println("Dry run: trusted catalog; no artifacts fetched or activated.")
				return nil
			}
			ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
			defer cancel()
			if e = s.Install(ctx, snap, plan, *bundle); e != nil {
				return e
			}
			fmt.Println("Installed. Commands:", filepath.Join(s.Root, "bin"))
		}
		return nil
	default:
		return fmt.Errorf("unknown command %q", args[0])
	}
}
func main() {
	if e := run(os.Args[1:]); e != nil {
		fmt.Fprintln(os.Stderr, "ipak:", e)
		os.Exit(1)
	}
}
