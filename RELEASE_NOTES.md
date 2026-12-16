# PrivacyForge 1.0.0 — Release Notes

By A.R.J. Native Linux desktop application for Ubuntu (x86_64).

## Included

- Privacy audit and score: recent files, trash, thumbnails, shell/tool
  history counts, browser/app cache locations, autostart, permissions.
- Preview-first cleanup: select exact items, review a dry-run preview with
  every path and action, confirm. Plans expire in five minutes; symbolic
  links are refused; only allowlisted home locations can be removed.
- Autostart review with user-override toggling; system entries never edited.
- Permissions overview for sensitive folders with previewed fixes.
- Metadata tool: inspect JPEG, PNG, WebP, PDF, and ZIP-based documents;
  save a cleaned copy for images and documents. Originals are never
  overwritten. PDF is inspect-only.
- In-app guide and GUIDE.md. Pro/sponsor architecture placeholder only; no
  checkout, wallet, or license activation is active.

## Assets

- `PrivacyForge-1.0.0-linux-x86_64.AppImage`
- `PrivacyForge-1.0.0-linux-amd64.deb`
- `SHA256SUMS` — verify downloads against these checksums.

## Signing status

Builds are unsigned; no trusted Linux signing identity is claimed.

## Limitations

Covers the current user account on this machine. Does not erase online
service data, browser sync, backups, other accounts, or system logs, and does
not securely overwrite free disk space. Browser history, cookies, and saved
passwords are managed inside each browser; cache locations are reported and
cache contents only are cleared.
