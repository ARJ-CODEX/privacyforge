# Research Notes — PrivacyForge

By A.R.J. Generic standards and competitor-category research; no external
text or code copied, no competitor names in the product.

## Standards and platform facts used

- Freedesktop specifications: Desktop Bookmark / XBEL recent-files file at
  `$XDG_DATA_HOME/recently-used.xbel`, Trash specification
  (`~/.local/share/Trash/files` + `info/*.trashinfo`), Autostart
  specification (`~/.config/autostart`, `/etc/xdg/autostart`, `Hidden` and
  `X-GNOME-Autostart-enabled` override keys), Desktop Entry specification,
  and XDG base directories (`~/.cache`, `~/.config`, `~/.local/share`).
- Ubuntu privacy settings: file-history recording and duration, automatic
  trash/temporary-file purge (`org.gnome.desktop.privacy` keys), read via
  `gsettings` and degraded gracefully when unavailable.
- Thumbnail cache layout under `~/.cache/thumbnails` (normal/large sizes),
  regenerated on demand.
- Shell/tool history files are per-user plain files; open shells can rewrite
  them on exit, so clearing must warn about that.
- Image metadata containers: JPEG APP1 EXIF/XMP, APP13 IPTC, COM segments;
  PNG tEXt/zTXt/iTXt/eXIf/tIME chunks with CRC validation; WebP EXIF/XMP
  chunks and VP8X feature flags; ZIP-based office documents keep properties
  in `docProps/*.xml` (or `meta.xml`), removable by rebuilding the archive
  without those entries while preserving compressed payloads.
- PDF metadata lives in the document information dictionary and XMP streams;
  safe removal needs a full parser/rewrite, so inspect-only is the honest
  scope for this build.

## Competitor-category expectations (generic)

Privacy/cleanup tools in this category are expected to: scan before acting,
show exactly what will be removed, require explicit confirmation, never
delete outside known locations, distinguish cache from profile data, report
sizes, and state limitations. PrivacyForge implements those expectations and
adds: server-side plan registration so the interface cannot invent paths,
plan expiry, symlink refusal, history contents never displayed, metadata
cleaning that never overwrites the original and re-inspects the copy, and a
measured Rust size scanner with automatic fallback.

## Honest limits

User account only; no online-service, sync, backup, other-account, or
system-log erasure; no secure free-space overwrite; browser history/cookies/
passwords remain managed by each browser; PDF inspect-only; unsigned builds.
