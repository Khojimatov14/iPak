package installer

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/catalog"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

func fetch(ctx context.Context, a catalog.Artifact, bundle, cache string) (string, error) {
	dest := filepath.Join(cache, a.SHA256)
	verify := func(p string) bool {
		f, e := os.Open(p)
		if e != nil {
			return false
		}
		defer f.Close()
		h := sha256.New()
		n, e := io.Copy(h, io.LimitReader(f, MaxDownload+1))
		return e == nil && n <= MaxDownload && hex.EncodeToString(h.Sum(nil)) == a.SHA256
	}
	if verify(dest) {
		return dest, nil
	}
	var source io.ReadCloser
	if bundle != "" {
		if a.Filename == "" {
			return "", fmt.Errorf("artifact missing bundle filename")
		}
		f, e := os.Open(filepath.Join(bundle, a.Filename))
		if e != nil {
			return "", e
		}
		source = f
	} else {
		if a.URL == "" {
			return "", fmt.Errorf("offline artifact: specify --bundle")
		}
		req, e := http.NewRequestWithContext(ctx, "GET", a.URL, nil)
		if e != nil {
			return "", e
		}
		client := &http.Client{Timeout: 2 * time.Minute, CheckRedirect: func(r *http.Request, via []*http.Request) error {
			if len(via) >= 5 || r.URL.Scheme != "https" {
				return fmt.Errorf("unsafe redirect")
			}
			return nil
		}}
		res, e := client.Do(req)
		if e != nil {
			return "", e
		}
		if res.StatusCode != 200 {
			res.Body.Close()
			return "", fmt.Errorf("download HTTP %d", res.StatusCode)
		}
		source = res.Body
	}
	defer source.Close()
	f, e := os.CreateTemp(cache, "download-")
	if e != nil {
		return "", e
	}
	tmp := f.Name()
	defer os.Remove(tmp)
	h := sha256.New()
	n, e := io.Copy(io.MultiWriter(f, h), io.LimitReader(source, MaxDownload+1))
	if e == nil {
		e = f.Sync()
	}
	ce := f.Close()
	if e != nil {
		return "", e
	}
	if ce != nil {
		return "", ce
	}
	if n > MaxDownload || hex.EncodeToString(h.Sum(nil)) != a.SHA256 {
		return "", fmt.Errorf("artifact size or SHA-256 verification failed")
	}
	if e = os.Rename(tmp, dest); e != nil {
		return "", e
	}
	return dest, nil
}
