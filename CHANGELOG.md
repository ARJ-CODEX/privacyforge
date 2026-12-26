# Changelog

## 1.0.3 — 2026-12-26

- A.R.J link icons in the app menu: GitHub, the A.R.J apps home and the coffee donate icon, with © A.R.J below them.
- No Pro checkout is configured in this release and no payment is taken in the app. To support A.R.J, use the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. The free version is complete.

## 1.0.2

- Hardening update from a full self-audit of the audit and cleanup engine.
- Recent-files parser: unclosed bookmarks can no longer freeze parsing.
- Autostart toggle: keys in other sections can no longer fake success.
- Permissions: world-writable home folder and setuid sensitive files are
  now flagged as needing fixes.
- Cleanup allowlist: container folders themselves are never deletion
  targets; plans are deduplicated and capped, results reported honestly.
- Labels are sanitized against bidi spoofing characters.
- Metadata: truncated JPEGs are invalid and APP12/JFXX segments are
  flagged and stripped; PNG/WebP files without real image data are
  rejected; ZIP comments are flagged and stripped and local/central
  name mismatches are refused.
- Renderer: audit refresh no longer races itself and selection survives
  refresh.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

## 1.0.1

- Back law: closing the PrivacyForge window now asks Stay / Exit first, with
  stronger wording when unsaved changes or a running operation would be
  lost. Internal Back/navigation stays immediate unless unsaved data or a
  running operation is at stake, then it asks with clear options.
- Confirmed exit runs cleanup and waits for helper processes to end, so
  no zombie or orphaned processes remain. Saved data/config preserved.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

- Permanent-test audit: cleanup, autostart and metadata actions share a main-process claim, and the trash scan reports when its cap truncates the count.

## 1.0.0

- Initial release by A.R.J: Ubuntu privacy audit with privacy score,
  preview-first cleanup (recent files, trash, thumbnails, history files,
  browser/app cache, permission fixes, desktop setting), autostart review,
  permissions overview, and metadata inspection/cleaning for JPEG, PNG, WebP,
  and ZIP-based documents with PDF inspect-only.
- Rust trace-size scanner with measured benefit and automatic Node fallback.
- Native AppImage and .deb builds with SHA256SUMS. Unsigned builds.
