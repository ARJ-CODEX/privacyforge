# Contributing

PrivacyForge is owned and directed by A.R.J.

## Bug reports

Report bugs with exact steps, expected and actual behavior, your Ubuntu
version, and the PrivacyForge version. Do not include private file contents,
history contents, or metadata from personal files in a report.

## Contributor credit

A verified bug reporter may opt in to be credited by chosen display name and
GitHub profile as a development contributor in CONTRIBUTORS.md. Credit is
added only after verification and explicit consent. A.R.J remains the owner
and retains decision authority. Spam and self-promotion are rejected.

## Code

All repository and application content is in English. Changes must keep the
safety model: read-only audit, dry-run preview, explicit confirmation,
allowlisted targets, symbolic-link refusal, and no network use.

## Building from a fresh checkout

The Rust trace-size scanner binary (`bin/privacyforge-scan`) is not stored
in the repository. Build it before packaging, or the packaged app falls
back to the slower Node size engine:

```sh
npm ci
npm run build:scanner   # requires a Rust toolchain (cargo)
npm test
npm run dist:linux      # AppImage and .deb into dist/
```
