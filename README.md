# PrivacyForge

Ubuntu privacy audit and cleanup by A.R.J. A native Linux desktop application
(AppImage and .deb) that shows the privacy traces your desktop keeps, and
removes only what you select after a dry-run preview.

## Highlights

- **Overview** — a privacy score driven by concrete findings, with counts for
  recent files, trash, history lines, thumbnails, browser cache, autostart,
  and permission issues.
- **Traces & Cleanup** — recent-files list, trash, thumbnail previews, shell
  and tool history files (counts only, contents never shown), and browser/app
  cache locations. Select exact items, review a dry-run preview with every
  path and action, then confirm. Plans expire after five minutes; symbolic
  links are refused; only allowlisted locations in your home folder can be
  removed.
- **Autostart** — login programs from user and system entries; toggling writes
  a user override and never edits system entries.
- **Permissions** — sensitive folders (`.ssh`, `.gnupg`, `.aws`, `.config`,
  keyrings, `.netrc`, shell history) checked against recommended modes, with
  fixes offered through the previewed cleanup flow.
- **Metadata** — inspect JPEG, PNG, WebP, PDF, and ZIP-based documents
  (DOCX, XLSX, PPTX, ODT, ODS, ODP, EPUB) for EXIF, XMP, text, and document
  properties; save a cleaned copy for images and documents. The original is
  never overwritten. PDF is inspect-only, stated plainly in the app.
- **Desktop settings** — reads recent-file recording and automatic purge
  settings when available; turning recording off is a previewed action.

## Safety model

The audit is read-only. The renderer never supplies filesystem paths for
destructive actions: a scan registers exact items in the main process, a plan
can only reference scanned items, and execution re-validates every target
against an allowlist and refuses symbolic links. The interface is sandboxed
with context isolation and no Node integration; untrusted text is rendered
without HTML injection. No network access is used.

## Install

Download the AppImage or .deb from the release assets, verify `SHA256SUMS`,
then run the AppImage or install the .deb with your package manager.
Builds are unsigned; no trusted Linux signing identity is claimed.

## Guide

See [GUIDE.md](GUIDE.md). The same guide is available inside the app.

## Pro and sponsoring

This build is fully usable for free. A Pro tier is planned architecture
only; no Pro checkout or license activation is active. To support A.R.J, use the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev.

## License

Proprietary A.R.J License. See [LICENSE](LICENSE).

## Contributor credit

A verified bug reporter may opt in to be credited by chosen display name and
GitHub profile as a development contributor. A.R.J remains the owner. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [CONTRIBUTORS.md](CONTRIBUTORS.md).

## Version 1.0.3 — A.R.J links

The app menu carries the A.R.J link icons — GitHub, the A.R.J apps home and the coffee donate icon — with © A.R.J below them.

Download PrivacyForge 1.0.3 (AppImage or .deb, Linux x86_64, unsigned) from the official releases page:
https://github.com/ARJ-CODEX/privacyforge/releases — verify your download against the published `SHA256SUMS` before installing.

## Version 1.0.2 — hardening update

Version 1.0.2 hardens the audit and cleanup engine: hostile or malformed
files (recent-files lists, images, ZIP-based documents) are rejected or
flagged instead of being trusted, autostart and permission checks can no
longer report false success, cleanup plans are deduplicated and capped,
and labels are sanitized against spoofing characters. The closing and
unsaved-changes behavior from 1.0.1 is unchanged, as described below.

### Closing and unsaved changes (since 1.0.1)

Closing the PrivacyForge window always asks **Stay** or **Exit** first, so the
app never closes by accident from its main screen. The question is
stronger when there are unsaved changes or work is running, and choosing
Stay leaves everything untouched. Internal Back/navigation is immediate
unless unsaved data or a running operation would be lost. If a cleanup is running, exiting waits for it to finish before the app closes.
After you confirm Exit, PrivacyForge stops its own helper processes and waits
for cleanup, so no zombie or orphaned processes are left behind. Saved
data and settings are preserved.

Download PrivacyForge 1.0.2 (AppImage or .deb, Linux x86_64, unsigned) from
the official releases page:
https://github.com/ARJ-CODEX/privacyforge/releases — verify your download
against the published `SHA256SUMS` before installing.
