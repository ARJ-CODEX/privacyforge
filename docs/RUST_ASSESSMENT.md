# Rust Assessment — PrivacyForge

By A.R.J. Standing rule: assess Rust first, use it only where a measured
benefit exists, keep a safe fallback.

## Candidate

Directory-size measurement of trace locations (trash, thumbnails, browser and
app caches). Cache trees routinely hold tens of thousands of small files, and
the audit must stay responsive. All other logic (XBEL/desktop parsing,
metadata rewriting, plan validation) is small, bounded, and already fast in
JavaScript, so it stays in JavaScript where it is directly unit-tested.

## Measurement

Synthetic tree: 20,000 files of 1 KB in 200 directories, 5 runs each,
median reported, process spawn included for Rust
(`scripts/benchmark.mjs`):

| Engine | Median | Result |
| --- | --- | --- |
| Node fallback (sequential walk) | 12,191.7 ms | 20,480,000 bytes, 20,000 files |
| Rust scanner (`privacyforge-scan`) | 686 ms | 20,480,000 bytes, 20,000 files |

Rust is about **17.8x faster** on this workload and returns identical
totals. The measurement filesystem is slow, which inflates both numbers, but
the ratio and the identical results are the decision basis.

## Decision

Ship the Rust scanner as a bundled, read-only helper
(`privacyforge-scan sizes <path>...`, JSON lines out, symlinks never
followed, unreadable entries skipped). If the helper is missing or fails,
the main process falls back to the bounded Node walk automatically and the
Overview reports which engine was used. The helper never deletes or modifies
anything; all destructive actions stay in the validated plan executor.
