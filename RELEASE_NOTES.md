# PrivacyForge 1.0.2

Hardening release by A.R.J. Native Linux desktop application: AppImage and
.deb (x64), unsigned; verify downloads against SHA256SUMS.

- Recent-files parsing can no longer be frozen by malformed entries.
- Autostart toggling and permission checks can no longer report false
  success; a world-writable home folder and setuid sensitive files are
  now flagged for fixing.
- Cleanup plans are deduplicated and capped, container folders are never
  deletion targets, and results are reported honestly.
- Displayed labels are sanitized against spoofing characters.
- Metadata inspection is stricter: truncated or data-less images are
  rejected, extra JPEG segments and ZIP comments are flagged and
  stripped from cleaned copies, and mismatched ZIP entries are refused.
- The audit view no longer races itself on refresh, and your selection
  survives a refresh.

## Assets

- `PrivacyForge-1.0.2-linux-x86_64.AppImage`
- `PrivacyForge-1.0.2-linux-amd64.deb`
- `SHA256SUMS` — verify downloads against these checksums.

---

# PrivacyForge 1.0.1

Back-law release by A.R.J. Native Linux desktop application: AppImage and
.deb (x64), unsigned; verify downloads against SHA256SUMS.

- Closing the window now asks Stay / Exit first, with stronger wording when
  unsaved changes or a running operation would be lost.
- Internal Back/navigation is immediate unless unsaved data or a running
  operation is at stake, then it asks with clear Keep/Discard options.
- A confirmed exit runs cleanup and waits for helper processes to end, so
  no zombie or orphaned processes remain. Saved data and settings are
  preserved.

- Helper processes are spawned in their own process group and killed as
  a group on timeout, cancel, and exit; a grandchild holding an output
  pipe can no longer hang or outlive the app.
- Cleanup targets are re-checked by real path immediately before
  deletion, so a symlinked intermediate folder cannot redirect a
  deletion outside the allowlisted home locations.
- The metadata tool now verifies the cleaned copy by reading the
  written file back before reporting success.

- Permanent-test audit: cleanup, autostart and metadata actions share a main-process claim, and the trash scan reports when its cap truncates the count.

---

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
