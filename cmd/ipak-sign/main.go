// ipak-sign is an offline development/release signing utility, not part of the installer.
package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/trust"
	"os"
	"strings"
	"time"
)

func writeNew(path string, b []byte, mode os.FileMode) error {
	f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if e != nil {
		return e
	}
	_, e = f.Write(b)
	if e == nil {
		e = f.Sync()
	}
	ce := f.Close()
	if e != nil {
		return e
	}
	return ce
}
func run(args []string) error {
	if len(args) == 4 && args[0] == "verify" {
		_, err := trust.Read(args[2], args[3], args[1], time.Now())
		return err
	}
	if len(args) == 3 && args[0] == "public" {
		b, e := os.ReadFile(args[1])
		if e != nil {
			return e
		}
		key, e := hex.DecodeString(strings.TrimSpace(string(b)))
		if e != nil || len(key) != ed25519.PrivateKeySize {
			return fmt.Errorf("invalid private key")
		}
		pub := ed25519.PrivateKey(key).Public().(ed25519.PublicKey)
		return writeNew(args[2], []byte(hex.EncodeToString(pub)+"\n"), 0644)
	}
	if len(args) == 3 && args[0] == "keygen" {
		pub, priv, e := ed25519.GenerateKey(rand.Reader)
		if e != nil {
			return e
		}
		if e = writeNew(args[1], []byte(hex.EncodeToString(priv)+"\n"), 0600); e != nil {
			return e
		}
		return writeNew(args[2], []byte(hex.EncodeToString(pub)+"\n"), 0644)
	}
	if len(args) == 4 && args[0] == "sign" {
		b, e := os.ReadFile(args[1])
		if e != nil {
			return e
		}
		key, e := hex.DecodeString(strings.TrimSpace(string(b)))
		if e != nil || len(key) != ed25519.PrivateKeySize {
			return fmt.Errorf("invalid private key")
		}
		b, e = os.ReadFile(args[2])
		if e != nil {
			return e
		}
		sig := ed25519.Sign(key, b)
		return writeNew(args[3], []byte(hex.EncodeToString(sig)+"\n"), 0644)
	}
	return fmt.Errorf("usage: ipak-sign keygen PRIVATE PUBLIC | public PRIVATE PUBLIC | sign PRIVATE CATALOG SIGNATURE | verify PUBLIC CATALOG SIGNATURE (output files must not exist)")
}
func main() {
	if e := run(os.Args[1:]); e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
}
