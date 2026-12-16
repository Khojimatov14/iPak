# Contributing

Open a focused pull request against `main`. Run `go test -race ./...`, `go vet ./...` and format Go files with gofmt. Development tools are Go commands using only the standard library.

For package changes, update pinned source URLs/hashes and dependency license inputs in `recipes/`. Build both architectures with `ipak-tool prepare`, then run `ipak-tool smoke`. GitHub Actions also tests native execution on Intel and Apple Silicon. Do not commit binaries, build caches, private keys or signing credentials.

A checksum pin from a first download is not a maintainer signature. Record how new pins were obtained. A new catalog must have a larger sequence and a fresh signature after any URL or metadata change.

Release publication uses a versioned GitHub Release, never workflow artifact URLs. See [GitHub workflow](docs/GITHUB.md).
