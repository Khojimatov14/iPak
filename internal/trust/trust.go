// Package trust authenticates exact catalog bytes against an explicitly trusted key.
package trust

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"io"
	"os"
	"time"
)

const MaxCatalog = 4 << 20

type Snapshot struct {
	Catalog     catalog.Catalog
	Fingerprint string
	Digest      string
}

func Read(path, signature, key string, now time.Time) (Snapshot, error) {
	var out Snapshot
	b, err := readLimited(path, MaxCatalog)
	if err != nil {
		return out, err
	}
	pub, err := readLimited(key, 1024)
	if err != nil {
		return out, err
	}
	pub, err = hex.DecodeString(string(bytes.TrimSpace(pub)))
	if err != nil || len(pub) != ed25519.PublicKeySize {
		return out, fmt.Errorf("invalid trusted public key")
	}
	sig, err := readLimited(signature, 1024)
	if err != nil {
		return out, err
	}
	sig, err = hex.DecodeString(string(bytes.TrimSpace(sig)))
	if err != nil || len(sig) != ed25519.SignatureSize || !ed25519.Verify(pub, b, sig) {
		return out, fmt.Errorf("catalog signature verification failed")
	}
	out.Catalog, err = catalog.Decode(bytes.NewReader(b))
	if err != nil {
		return out, err
	}
	if out.Catalog.Sequence < 1 || !now.Before(out.Catalog.Expires) {
		return out, fmt.Errorf("catalog expired or missing positive sequence")
	}
	h := sha256.Sum256(pub)
	out.Fingerprint = hex.EncodeToString(h[:])
	h = sha256.Sum256(b)
	out.Digest = hex.EncodeToString(h[:])
	return out, nil
}
func readLimited(path string, limit int64) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := ioReadLimit(f, limit)
	return b, err
}

func ioReadLimit(r io.Reader, limit int64) ([]byte, error) {
	b, e := io.ReadAll(io.LimitReader(r, limit+1))
	if e == nil && int64(len(b)) > limit {
		e = fmt.Errorf("file exceeds size limit")
	}
	return b, e
}
