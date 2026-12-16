Development preview for macOS 15+ on Intel and Apple Silicon.

- iPak 0.3.0-dev: install, remove, list, doctor, search, info and persistent setup.
- jq 1.8.2, ripgrep 16.0.0 and tree 2.3.2, with separate amd64/arm64 artifacts.
- Signed catalog, SHA-256 verification, bounded extraction, native Mach-O checks and atomic generation activation.
- Packages are hosted at versioned GitHub Release URLs; private signing keys are not uploaded.

This preview uses the explicitly selected development public key in `trust/development.pub`. Its raw-key SHA-256 fingerprint is `2a0ec2e9435c120ae32f53c7d3388de09debffd627484d9d74918b27a8db42a2`. Ad-hoc code signing is not Apple Developer ID/notarization. The signed catalog expires after 30 days; a newer signed snapshot is needed afterward. Upgrade and signing-key rotation are not yet implemented.
