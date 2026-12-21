# Package icons

Package marks work entirely offline. `src/lib/brand-icons.ts` bundles a curated subset of Simple Icons SVG paths; no CDN, image request, or icon dependency is used at runtime. Source revision, upstream source links, individual license metadata and brand guidelines are recorded in `src/assets/package-icons/NOTICE.json`. The upstream CC0 license is included alongside it. Brand trademarks belong to their respective owners; the marks identify packages and do not imply endorsement.

`src/lib/package-icons.ts` maps exact package identifiers to icons. Include aliases for each supported manager (including qualified WinGet IDs). Version normalization is deliberately limited to known runtimes and manager conventions. Never match arbitrary substrings or descriptions: `python-helper` is not Python, and a PostgreSQL extension is not the PostgreSQL server.

Use an existing Lucide symbol when a reliable brand mark is unavailable. Unknown packages receive the neutral package symbol. Do not invent a logo or reuse another product's mark. Colors are adjusted against the light/dark surface while preserving the original silhouette. `PackageMark` resolves package identity on render, so saved pins also pick up updated artwork.

To add a brand: obtain its SVG from a pinned Simple Icons revision, retain its paths and metadata/license, add exact aliases, and extend the identity tests. Keep assets local and test both themes, compact cards and offline rendering.
