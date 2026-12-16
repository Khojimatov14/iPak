package installer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"github.com/Khojimatov14/iPak/internal/trust"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
)

type Record struct {
	Name         string   `json:"name"`
	Version      string   `json:"version"`
	Arch         string   `json:"arch"`
	Digest       string   `json:"sha256"`
	Commands     []string `json:"commands"`
	Dependencies []string `json:"dependencies"`
}
type State struct {
	Sequence    int64             `json:"sequence"`
	CatalogHash string            `json:"catalog_hash"`
	Key         string            `json:"key_fingerprint"`
	Packages    map[string]Record `json:"packages"`
}
type Store struct {
	Root  string
	state State
	lock  *os.File
}

func realDir(path string) error {
	if e := os.Mkdir(path, 0755); e != nil && !os.IsExist(e) {
		return e
	}
	s, e := os.Lstat(path)
	if e != nil {
		return e
	}
	if !s.IsDir() || s.Mode()&os.ModeSymlink != 0 {
		return fmt.Errorf("expected ordinary directory: %s", path)
	}
	return nil
}
func Open(root string) (*Store, error) {
	root, e := filepath.Abs(root)
	if e != nil {
		return nil, e
	}
	if e = os.MkdirAll(filepath.Dir(root), 0755); e != nil {
		return nil, e
	}
	if e = realDir(root); e != nil {
		return nil, e
	}
	fd, e := syscall.Open(filepath.Join(root, "lock"), syscall.O_CREAT|syscall.O_RDWR|syscall.O_NOFOLLOW, 0600)
	if e != nil {
		return nil, e
	}
	f := os.NewFile(uintptr(fd), "ipak-lock")
	if e = syscall.Flock(fd, syscall.LOCK_EX|syscall.LOCK_NB); e != nil {
		f.Close()
		return nil, fmt.Errorf("another iPak operation holds the lock: %w", e)
	}
	s := &Store{Root: root, lock: f, state: State{Packages: map[string]Record{}}}
	fail := func(e error) (*Store, error) { s.Close(); return nil, e }
	for _, d := range []string{"packages", "generations", "staging", "cache"} {
		if e = realDir(filepath.Join(root, d)); e != nil {
			return fail(e)
		}
	}
	bin := filepath.Join(root, "bin")
	if _, e = os.Lstat(bin); os.IsNotExist(e) {
		if e = os.Symlink("current/bin", bin); e != nil {
			return fail(e)
		}
	} else {
		target, err := os.Readlink(bin)
		if err != nil || target != "current/bin" {
			return fail(fmt.Errorf("refusing existing bin path: %s", bin))
		}
	}
	current := filepath.Join(root, "current")
	target, e := os.Readlink(current)
	if os.IsNotExist(e) {
		return s, nil
	}
	if e != nil {
		return fail(e)
	}
	if !strings.HasPrefix(target, "generations/") || !catalog.ValidName(strings.TrimPrefix(target, "generations/")) {
		return fail(fmt.Errorf("invalid current generation link"))
	}
	generation := filepath.Join(root, target)
	st, e := os.Lstat(generation)
	if e != nil || !st.IsDir() {
		return fail(fmt.Errorf("invalid generation directory"))
	}
	fstate, e := os.Open(filepath.Join(generation, "state.json"))
	if e != nil {
		return fail(e)
	}
	b, e := io.ReadAll(io.LimitReader(fstate, 4<<20+1))
	fstate.Close()
	if e != nil || len(b) > 4<<20 {
		return fail(fmt.Errorf("invalid state size"))
	}
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if e = dec.Decode(&s.state); e != nil {
		return fail(e)
	}
	var extra any
	if dec.Decode(&extra) != io.EOF {
		return fail(fmt.Errorf("invalid trailing state data"))
	}
	if e = s.validateState(); e != nil {
		return fail(e)
	}
	return s, nil
}
func (s *Store) Close() {
	if s.lock != nil {
		syscall.Flock(int(s.lock.Fd()), syscall.LOCK_UN)
		s.lock.Close()
		s.lock = nil
	}
}
func (s *Store) validateState() error {
	if s.state.Packages == nil {
		return fmt.Errorf("invalid installed state")
	}
	for name, r := range s.state.Packages {
		if name != r.Name || !catalog.ValidName(name) || !catalog.ValidName(r.Version) || (r.Arch != "amd64" && r.Arch != "arm64") || len(r.Digest) != 64 {
			return fmt.Errorf("invalid installed record")
		}
		for _, c := range r.Digest {
			if !strings.ContainsRune("0123456789abcdef", c) {
				return fmt.Errorf("invalid installed digest")
			}
		}
		for _, cmd := range r.Commands {
			if !catalog.ValidName(cmd) {
				return fmt.Errorf("invalid installed command")
			}
		}
	}
	return nil
}
func (s *Store) Records() []Record {
	out := []Record{}
	for _, r := range s.state.Packages {
		out = append(out, r)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}
func (s *Store) dir(r Record) string {
	return filepath.Join(s.Root, "packages", r.Name, r.Version+"-"+r.Arch+"-"+r.Digest)
}
func (s *Store) CheckTrust(snapshot trust.Snapshot) error {
	if s.state.Key != "" && s.state.Key != snapshot.Fingerprint {
		return fmt.Errorf("trusted catalog key changed; key rotation is not yet supported")
	}
	if snapshot.Catalog.Sequence < s.state.Sequence {
		return fmt.Errorf("catalog rollback rejected")
	}
	if snapshot.Catalog.Sequence == s.state.Sequence && s.state.CatalogHash != "" && snapshot.Digest != s.state.CatalogHash {
		return fmt.Errorf("catalog changed without sequence increment")
	}
	return nil
}
func (s *Store) prepare(plan []Item) (State, []Item, error) {
	next := State{Sequence: s.state.Sequence, CatalogHash: s.state.CatalogHash, Key: s.state.Key, Packages: map[string]Record{}}
	owners := map[string]string{}
	for name, r := range s.state.Packages {
		next.Packages[name] = r
		for _, cmd := range r.Commands {
			owners[cmd] = name
		}
	}
	var pending []Item
	for _, item := range plan {
		p, a := item.Package, item.Artifact
		r := Record{p.Name, p.Version, a.Arch, a.SHA256, p.Commands, p.Dependencies}
		if old, ok := next.Packages[p.Name]; ok {
			if !sameRecord(old, r) {
				return State{}, nil, fmt.Errorf("%s already installed with different metadata; upgrades are not yet supported", p.Name)
			}
			for _, cmd := range old.Commands {
				if err := checkExecutable(filepath.Join(s.dir(old), "bin", cmd), old.Arch); err != nil {
					return State{}, nil, err
				}
			}
			continue
		}
		for _, cmd := range p.Commands {
			if owner, ok := owners[cmd]; ok {
				return State{}, nil, fmt.Errorf("command %s already owned by %s", cmd, owner)
			}
			owners[cmd] = p.Name
		}
		next.Packages[p.Name] = r
		pending = append(pending, item)
	}
	for _, r := range next.Packages {
		for _, dep := range r.Dependencies {
			if _, ok := next.Packages[dep]; !ok {
				return State{}, nil, fmt.Errorf("missing installed dependency %s", dep)
			}
		}
	}
	return next, pending, nil
}

func (s *Store) CheckPlan(plan []Item) error { _, _, err := s.prepare(plan); return err }

func (s *Store) Install(ctx context.Context, snapshot trust.Snapshot, plan []Item, bundle string) (err error) {
	if err = s.CheckTrust(snapshot); err != nil {
		return err
	}
	next, pending, err := s.prepare(plan)
	if err != nil {
		return err
	}
	next.Sequence = snapshot.Catalog.Sequence
	next.CatalogHash = snapshot.Digest
	next.Key = snapshot.Fingerprint
	stage, err := os.MkdirTemp(filepath.Join(s.Root, "staging"), "install-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	// Download and validate every package before making it visible.
	for _, item := range pending {
		if err = ctx.Err(); err != nil {
			return err
		}
		archive, e := fetch(ctx, item.Artifact, bundle, filepath.Join(s.Root, "cache"))
		if e != nil {
			return e
		}
		dest := filepath.Join(stage, item.Package.Name)
		if err = os.Mkdir(dest, 0755); err != nil {
			return err
		}
		f, e := os.Open(archive)
		if e != nil {
			return e
		}
		e = extract(f, dest)
		f.Close()
		if e != nil {
			return e
		}
		for _, cmd := range item.Package.Commands {
			if err = checkExecutable(filepath.Join(dest, "bin", cmd), item.Artifact.Arch); err != nil {
				return err
			}
		}
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	var created []string
	committed := false
	defer func() {
		if !committed {
			for _, p := range created {
				os.RemoveAll(p)
			}
		}
	}()
	for _, item := range pending {
		rec := next.Packages[item.Package.Name]
		dest := s.dir(rec)
		if err = realDir(filepath.Dir(dest)); err != nil {
			return err
		}
		// Unreferenced content at this exact path can be left by an interrupted install.
		if _, e := os.Lstat(dest); e == nil {
			if err = os.RemoveAll(dest); err != nil {
				return err
			}
		} else if !os.IsNotExist(e) {
			return e
		}
		if err = os.Rename(filepath.Join(stage, rec.Name), dest); err != nil {
			return err
		}
		created = append(created, dest)
		if err = syncDir(filepath.Dir(dest)); err != nil {
			return err
		}
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	committed, err = s.commit(next)
	return err
}
func sameRecord(a, b Record) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return bytes.Equal(x, y)
}
func (s *Store) Remove(names []string) error {
	remove := map[string]bool{}
	for _, name := range names {
		if _, ok := s.state.Packages[name]; !ok {
			return fmt.Errorf("package %q is not installed", name)
		}
		remove[name] = true
	}
	next := s.state
	next.Packages = map[string]Record{}
	for name, r := range s.state.Packages {
		if remove[name] {
			continue
		}
		for _, dep := range r.Dependencies {
			if remove[dep] {
				return fmt.Errorf("%s is required by %s", dep, name)
			}
		}
		next.Packages[name] = r
	}
	var old []Record
	for name := range remove {
		old = append(old, s.state.Packages[name])
	}
	committed, e := s.commit(next)
	if e != nil {
		return e
	}
	if !committed {
		return fmt.Errorf("remove was not committed")
	}
	for _, r := range old {
		if e = os.RemoveAll(s.dir(r)); e != nil {
			return fmt.Errorf("removed from active state, cleanup failed: %w", e)
		}
	}
	return nil
}
func (s *Store) commit(next State) (committed bool, err error) {
	generation, err := os.MkdirTemp(filepath.Join(s.Root, "generations"), "gen-")
	if err != nil {
		return false, err
	}
	defer func() {
		if !committed {
			os.RemoveAll(generation)
		}
	}()
	bin := filepath.Join(generation, "bin")
	if err = os.Mkdir(bin, 0755); err != nil {
		return false, err
	}
	for _, r := range next.Packages {
		for _, cmd := range r.Commands {
			if err = os.Symlink(filepath.Join(s.dir(r), "bin", cmd), filepath.Join(bin, cmd)); err != nil {
				return false, err
			}
		}
	}
	b, err := json.MarshalIndent(next, "", "  ")
	if err != nil {
		return false, err
	}
	f, err := os.OpenFile(filepath.Join(generation, "state.json"), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return false, err
	}
	_, err = f.Write(b)
	if err == nil {
		err = f.Sync()
	}
	ce := f.Close()
	if err != nil {
		return false, err
	}
	if ce != nil {
		return false, ce
	}
	for _, p := range []string{bin, generation, filepath.Dir(generation)} {
		if err = syncDir(p); err != nil {
			return false, err
		}
	}
	tmp, err := os.CreateTemp(s.Root, ".current-")
	if err != nil {
		return false, err
	}
	link := tmp.Name()
	tmp.Close()
	os.Remove(link)
	defer os.Remove(link)
	if err = os.Symlink("generations/"+filepath.Base(generation), link); err != nil {
		return false, err
	}
	if err = os.Rename(link, filepath.Join(s.Root, "current")); err != nil {
		return false, err
	}
	committed = true
	s.state = next
	if err = syncDir(s.Root); err != nil {
		return true, fmt.Errorf("activation committed but directory sync failed: %w", err)
	}
	return true, nil
}
func syncDir(path string) error {
	f, e := os.Open(path)
	if e != nil {
		return e
	}
	defer f.Close()
	return f.Sync()
}

// Check verifies active links without running installed programs.
func (s *Store) Check() error {
	var issues []error
	for _, r := range s.Records() {
		for _, cmd := range r.Commands {
			expected := filepath.Join(s.dir(r), "bin", cmd)
			actual, e := os.Readlink(filepath.Join(s.Root, "bin", cmd))
			if e != nil || actual != expected {
				issues = append(issues, fmt.Errorf("broken command link: %s", cmd))
				continue
			}
			if e = checkExecutable(expected, r.Arch); e != nil {
				issues = append(issues, e)
			}
		}
	}
	return errors.Join(issues...)
}
