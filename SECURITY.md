# Security boundary

This is a desktop foundation, not a production package installation service.
Manager probes are fixed, read-only commands. The webview is not granted arbitrary
shell, filesystem or process permissions. Install plans are validated data and are
never executed. No password, account or cloud connection is required.

Elevation helpers, durable operation recovery, signed distribution, verified live
catalog metadata and update execution must be designed and tested before enabling
package mutations. Report vulnerabilities through the repository's private
security reporting feature when available; do not publish secrets in issues.
