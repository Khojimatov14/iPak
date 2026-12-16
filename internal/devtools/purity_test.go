package devtools

import (
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A source/CI regression guard: the repository must not regain interpreter scripts.
func TestRepositoryUsesGoTooling(t *testing.T) {
	root := filepath.Join("..", "..")
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, e error) error {
		if e != nil {
			return e
		}
		if d.IsDir() {
			switch d.Name() {
			case ".git", "build", "bin", "dist":
				return filepath.SkipDir
			}
			return nil
		}
		if strings.ToLower(filepath.Ext(p)) == ".py" || strings.ToLower(filepath.Ext(p)) == ".pyc" {
			t.Errorf("interpreter script remains: %s", p)
		}
		if strings.Contains(filepath.ToSlash(p), ".github/workflows/") {
			b, e := os.ReadFile(p)
			if e != nil {
				return e
			}
			for _, word := range []string{"python", "pypy", "scripts/"} {
				if strings.Contains(strings.ToLower(string(b)), word) {
					t.Errorf("workflow retains legacy tooling %q: %s", word, p)
				}
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
