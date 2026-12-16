package installer

import (
	"fmt"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"github.com/Khojimatov14/iPak/internal/platform"
)

type Item struct {
	Package  catalog.Package
	Artifact catalog.Artifact
}

func Plan(c catalog.Catalog, names []string, p platform.Platform) ([]Item, error) {
	if p.OS != "darwin" || (p.Arch != "amd64" && p.Arch != "arm64") {
		return nil, fmt.Errorf("unsupported platform")
	}
	if cmp, err := platform.Compare(p.Version, "15.0"); err != nil || cmp < 0 {
		return nil, fmt.Errorf("iPak requires macOS 15+")
	}
	byName := map[string]catalog.Package{}
	for _, pkg := range c.Packages {
		byName[pkg.Name] = pkg
	}
	state := map[string]int{}
	var out []Item
	commands := map[string]string{}
	var visit func(string) error
	visit = func(name string) error {
		if state[name] == 1 {
			return fmt.Errorf("dependency cycle at %s", name)
		}
		if state[name] == 2 {
			return nil
		}
		pkg, ok := byName[name]
		if !ok {
			return fmt.Errorf("package %q not found", name)
		}
		state[name] = 1
		for _, dep := range pkg.Dependencies {
			if err := visit(dep); err != nil {
				return err
			}
		}
		var chosen *catalog.Artifact
		for i := range pkg.Artifacts {
			a := &pkg.Artifacts[i]
			if a.OS == p.OS && a.Arch == p.Arch {
				cmp, e := platform.Compare(p.Version, a.MinMacOS)
				if e != nil {
					return e
				}
				if cmp >= 0 {
					chosen = a
				}
			}
		}
		if chosen == nil {
			return fmt.Errorf("no compatible artifact for %s on %s/%s macOS %s", name, p.OS, p.Arch, p.Version)
		}
		if len(pkg.Commands) == 0 {
			return fmt.Errorf("package %s has no commands", name)
		}
		for _, cmd := range pkg.Commands {
			if old, ok := commands[cmd]; ok {
				return fmt.Errorf("command %s conflicts: %s and %s", cmd, old, name)
			}
			commands[cmd] = name
		}
		out = append(out, Item{pkg, *chosen})
		state[name] = 2
		return nil
	}
	for _, name := range names {
		if err := visit(name); err != nil {
			return nil, err
		}
	}
	return out, nil
}
