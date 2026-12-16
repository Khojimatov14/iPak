package platform

import (
	"fmt"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
)

type Platform struct{ OS, Arch, Version string }

func Detect() (Platform, error) {
	p := Platform{OS: runtime.GOOS, Arch: runtime.GOARCH}
	if p.OS != "darwin" {
		return p, fmt.Errorf("installation currently supports macOS only")
	}
	b, err := exec.Command("/usr/sbin/sysctl", "-n", "hw.optional.arm64").Output()
	if err == nil && strings.TrimSpace(string(b)) == "1" {
		p.Arch = "arm64"
	}
	b, err = exec.Command("/usr/bin/sw_vers", "-productVersion").Output()
	if err != nil {
		return p, err
	}
	p.Version = strings.TrimSpace(string(b))
	if _, err = Compare(p.Version, "15.0"); err != nil {
		return p, err
	}
	return p, nil
}
func Compare(a, b string) (int, error) {
	parse := func(s string) ([3]int, error) {
		var n [3]int
		parts := strings.Split(s, ".")
		if len(parts) < 1 || len(parts) > 3 {
			return n, fmt.Errorf("invalid macOS version %q", s)
		}
		for i, v := range parts {
			if v == "" {
				return n, fmt.Errorf("invalid macOS version")
			}
			for _, c := range v {
				if c < '0' || c > '9' {
					return n, fmt.Errorf("invalid macOS version")
				}
			}
			x, e := strconv.Atoi(v)
			if e != nil {
				return n, e
			}
			n[i] = x
		}
		return n, nil
	}
	x, e := parse(a)
	if e != nil {
		return 0, e
	}
	y, e := parse(b)
	if e != nil {
		return 0, e
	}
	for i := range x {
		if x[i] < y[i] {
			return -1, nil
		}
		if x[i] > y[i] {
			return 1, nil
		}
	}
	return 0, nil
}
