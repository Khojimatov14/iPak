package installer

import (
	"debug/macho"
	"fmt"
	"os"
)

func checkExecutable(path, arch string) error {
	s, e := os.Lstat(path)
	if e != nil {
		return e
	}
	if !s.Mode().IsRegular() || s.Mode()&0111 == 0 {
		return fmt.Errorf("command is not an ordinary executable: %s", path)
	}
	f, e := macho.Open(path)
	if e != nil {
		return fmt.Errorf("invalid Mach-O command %s: %w", path, e)
	}
	defer f.Close()
	want := macho.CpuAmd64
	if arch == "arm64" {
		want = macho.CpuArm64
	}
	if f.Cpu != want || f.Type != macho.TypeExec {
		return fmt.Errorf("wrong executable architecture/type for %s", path)
	}
	return nil
}
