package installer

import (
	"archive/tar"
	"compress/gzip"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
)

const MaxDownload int64 = 128 << 20
const MaxExpanded int64 = 512 << 20
const MaxFiles = 10000

// Only ordinary directories/files are accepted; links, devices and traversal are rejected.
func extract(r io.Reader, dest string) error {
	root, err := os.OpenRoot(dest)
	if err != nil {
		return err
	}
	defer root.Close()
	gz, err := gzip.NewReader(r)
	if err != nil {
		return err
	}
	defer gz.Close()
	budget := &io.LimitedReader{R: gz, N: MaxExpanded + MaxFiles*2048 + 1}
	tr := tar.NewReader(budget)
	var total int64
	seen := map[string]bool{}
	for count := 0; ; count++ {
		h, err := tr.Next()
		if err == io.EOF {
			_, err = io.Copy(io.Discard, budget)
			if err == nil && budget.N == 0 {
				return fmt.Errorf("archive stream size limit exceeded")
			}
			if err != nil {
				return err
			}
			var dirs []string
			err = filepath.WalkDir(dest, func(p string, d os.DirEntry, e error) error {
				if e != nil {
					return e
				}
				if d.IsDir() {
					dirs = append(dirs, p)
				}
				return nil
			})
			if err != nil {
				return err
			}
			for i := len(dirs) - 1; i >= 0; i-- {
				if err = syncDir(dirs[i]); err != nil {
					return err
				}
			}
			return nil
		}
		if err != nil {
			return err
		}
		if count >= MaxFiles {
			return fmt.Errorf("too many archive entries")
		}
		if !filepath.IsLocal(h.Name) {
			return fmt.Errorf("non-local archive path %q", h.Name)
		}
		name := strings.TrimSuffix(h.Name, "/")
		clean := path.Clean(name)
		if name == "" || (clean == "." || clean == "..") || clean != name || path.IsAbs(name) || strings.Contains(name, "\\") || strings.HasPrefix(name, "../") || seen[name] {
			return fmt.Errorf("unsafe or duplicate archive path %q", h.Name)
		}
		seen[name] = true
		target, err := filepath.Localize(name)
		if err != nil {
			return fmt.Errorf("invalid local archive path: %w", err)
		}
		switch h.Typeflag {
		case tar.TypeDir:
			if err := root.MkdirAll(target, 0755); err != nil {
				return err
			}
		case tar.TypeReg, tar.TypeRegA:
			if h.Size < 0 || h.Size > MaxExpanded-total {
				return fmt.Errorf("archive expanded size limit exceeded")
			}
			total += h.Size
			if err := root.MkdirAll(filepath.Dir(target), 0755); err != nil {
				return err
			}
			mode := os.FileMode(0644)
			if h.Mode&0111 != 0 {
				mode = 0755
			}
			f, err := root.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
			if err != nil {
				return err
			}
			_, err = io.CopyN(f, tr, h.Size)
			if err == nil {
				err = f.Sync()
			}
			closeErr := f.Close()
			if err != nil {
				return err
			}
			if closeErr != nil {
				return closeErr
			}
		default:
			return fmt.Errorf("unsupported archive entry type %d", h.Typeflag)
		}
	}
}

// ExtractArchive opens a bounded canonical package/source archive beneath dest.
// dest must already exist; links and non-regular payloads are rejected.
func ExtractArchive(r io.Reader, dest string) error { return extract(r, dest) }
