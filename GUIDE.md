# PrivacyForge Guide

Version 1.0.3. Download: https://github.com/ARJ-CODEX/privacyforge/releases

By A.R.J. This guide is also available inside the app (Guide view).

## What PrivacyForge does

PrivacyForge audits the privacy traces a Ubuntu desktop keeps for your user
account: the recent-files list, the trash, thumbnail previews, shell and tool
history files, browser and app cache locations, login autostart entries, and
the permissions of sensitive folders. It can also inspect a photo or document
for embedded metadata and save a cleaned copy.

The audit is read-only. Nothing is deleted, truncated, or changed until you
select exact items, review a dry-run preview that lists every action and
path, and confirm.

## Setup

Download the AppImage or .deb, verify it against `SHA256SUMS`, then run the
AppImage (make it executable first if needed) or install the .deb with your
package manager. Builds are unsigned; no trusted Linux signing identity is
claimed. PrivacyForge needs no account and uses no network access.

## Overview and privacy score

The score starts at 100 and is reduced only by concrete findings: recorded
recent files, trash contents, history lines, thumbnail previews, browser
cache size, enabled autostart entries, permission issues, and whether the
desktop is set to record recent files. It is a guide for review, not a
security certification.

## Traces and cleanup

- **Recent files:** the desktop records opened files in
  `~/.local/share/recently-used.xbel`. Clearing empties that list; your files
  are not touched.
- **Trash:** items in `~/.local/share/Trash`. Deleting from here is permanent.
- **Thumbnails:** preview images under `~/.cache/thumbnails`. They are
  regenerated on demand, but they can reveal what files looked like after the
  originals are gone.
- **History files:** shell and tool histories such as `~/.bash_history`.
  PrivacyForge shows counts only, never the contents. Clearing truncates the
  file and keeps its permissions. Open terminals may write history back when
  they close, so close them first for a complete clear.
- **Browser and app caches:** cache folders under `~/.cache`, plus Snap and
  Flatpak cache locations. Only cache contents are cleared. Cookies,
  passwords, and browsing history live in the browser profile, are not in
  these folders, and are not touched. Close the browser before clearing its
  cache.

Every cleanup follows the same path: select items, choose **Review dry run**,
check the exact preview, then confirm. Plans expire after five minutes.
Symbolic links are refused, and only allowlisted locations inside your home
folder can ever be removed.

## Autostart

Entries come from `~/.config/autostart` (yours) and `/etc/xdg/autostart`
(system). Toggling writes a user override in your own autostart folder; system
entries are never edited. Review the command each entry runs before trusting
it.

## Permissions

PrivacyForge checks your home folder and sensitive locations such as `.ssh`,
`.gnupg`, `.aws`, `.config`, keyrings, `.netrc`, and the shell history file.
Sensitive folders should normally be `700` and sensitive files `600`, so other
accounts on the machine cannot read them. A world-writable home folder is
also flagged, with `755` as the recommended fix. Fixes are offered as previewed
cleanup items, never applied silently.

## Metadata tool

Choose a JPEG, PNG, WebP, PDF, or ZIP-based document (DOCX, XLSX, PPTX, ODT,
ODS, ODP, EPUB). PrivacyForge lists embedded metadata such as EXIF camera and
GPS data, XMP editing history, text chunks, and document properties.

For images and ZIP-based documents it can save a cleaned copy with that
metadata removed. The original is never overwritten, and the copy is
re-inspected after writing. Color profiles are kept so colors do not shift.

PDF files are inspect-only: rewriting a PDF safely needs a full PDF parser,
and a partial rewrite can corrupt the file. PrivacyForge reports what a PDF
contains instead of risking damage.

## Desktop privacy settings

When available, PrivacyForge reads the desktop privacy settings for recording
recent files and automatic trash and temporary-file removal. If recent-file
recording is on, a previewed cleanup item can turn it off. You can change it
back in system Settings at any time.

## Pro and sponsoring

This build is fully usable for free. A Pro tier is planned architecture
only: no Pro checkout or license activation is active in this build, and
nothing in the app asks for payment details. To support A.R.J, tap the coffee icon — it opens the official donate page.

## Limitations, stated plainly

PrivacyForge covers your user account on this machine. It does not erase data
held by online services, browser sync, backups, other user accounts, or
system logs, and it does not securely overwrite free disk space. Deleted files
may remain recoverable from storage until overwritten; use full-disk
encryption for data at rest.

Browser history, cookies, and saved passwords are managed inside each
browser; PrivacyForge reports cache locations and clears cache only.

## Data safety

The audit changes nothing. Cleanup requires selection, a dry-run preview, and
confirmation, and is limited to allowlisted locations. Metadata cleaning
writes a new copy and refuses to overwrite the original or an existing file.

## Troubleshooting

- **A scan expired:** run the audit again; scans and plans expire so stale
  previews cannot delete new data.
- **An item failed:** the result list says why. Common causes are a browser
  still running, a file removed by another program, or a symbolic link, which
  PrivacyForge refuses on purpose.
- **History came back:** an open terminal wrote its in-memory history on
  exit. Close terminals, then clear again.
- **No desktop settings shown:** the settings service is unavailable in this
  session; the rest of the audit still works.

## Platform notes

Ubuntu and other Linux desktops with XDG locations. AppImage and .deb builds
are provided for x86_64. Desktop-settings reading uses the GNOME settings
service when present and degrades gracefully without it.

## Contributor credit

A verified bug reporter may opt in to be credited by chosen display name and
GitHub profile as a development contributor. A.R.J remains the owner. See
CONTRIBUTING.md and CONTRIBUTORS.md in the repository.

## Closing the app and unsaved changes

Closing the PrivacyForge window always asks Stay or Exit first, so the app never closes by accident from its main screen. The question is stronger when there are unsaved changes or work is running, and choosing Stay leaves everything untouched. Moving between views is immediate and keeps your cleanup selection. If a cleanup is running, exiting waits for it to finish before the app closes. After you confirm Exit, PrivacyForge stops its own helper processes and waits for cleanup, so no zombie or orphaned processes are left behind. Your saved data and settings are preserved.
