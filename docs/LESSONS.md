# Lessons — PrivacyForge

By A.R.J. Mistakes found during build and simulation, with solutions to
reuse in later apps.

## 1. Icon shield path was asymmetric (looked like a "7")

- **Mistake:** the first parametric shield path mirrored the left side
  incorrectly; the contact sheet showed a distorted shield.
- **Solution:** build one side (peaked top, straight upper side, eased taper
  to a centered point) and mirror it exactly. Always inspect the contact
  sheet (circle/squircle/rounded/square, 96/64/48/32 px) before shipping.
  Frame inset was also increased so the gold ring stays inside a circle mask.

## 2. Trashed symlink was listed but cleanup always failed

- **Mistake:** simulation fixture put a symlink in the trash pointing at a
  sentinel file. The audit listed it as a deletable trash item, but the
  executor refused all symlinks, so confirmed cleanup reported a failure.
- **Solution:** a trashed symlink is unlinked itself (its target is never
  touched); symlinks in every other category stay refused. Simulation now
  verifies the link is gone and the target sentinel is intact. Rule: every
  item the audit offers must be executable, or not offered.

## 3. Desktop settings are not isolated by a fixture HOME

- **Mistake:** with `HOME` pointed at the fixture, `gsettings` still read the
  real session's desktop privacy settings through the session bus
  (`remember-recent-files` reported true from the host session).
- **Solution:** simulation never selects the settings category, and the
  self-test is fixture-gated by marker file plus exact-home environment
  match. Rule: fixture HOME isolates files, not session services; treat
  settings writes as host-affecting in any test.

## 4. `node --test tests/` does not discover tests on this Node version

- **Mistake:** the test script used a directory argument and failed with
  module-not-found.
- **Solution:** use an explicit glob, `node --test tests/*.test.mjs`.

## 5. Electron as root needs the sandbox disabled for smoke runs

- **Mistake:** `electron --version` and smoke runs fail as root without
  `--no-sandbox`.
- **Solution:** simulation sets `ELECTRON_DISABLE_SANDBOX=1` only for the
  test harness environment. The shipped app keeps sandbox, context
  isolation, and no Node integration for real users.

## 6. Programmatic content focus drew a full gold outline

- **Mistake:** navigating focused the content region, which rendered a large
  outline that looked like a border bug in the small-window screenshot.
- **Solution:** `#content:focus{outline:none}` for the `tabindex="-1"`
  region only; interactive controls keep visible focus rings.

## Simulation results (fixture home, real app)

Fixture: 120 recent entries (including hostile quoted/markup names), 41 trash
items (including a symlink to a sentinel and a hostile filename), 3,200
history lines, 800 thumbnails, 1,500 browser-cache files plus a symlink
child, 4 autostart entries, loose `.ssh` permissions, real JPEG/PNG/DOCX
files with metadata.

- Audit: score 38, Rust engine, about 0.9 s. Cleanup of confirmed plan:
  about 0.8 s. Main-process memory about 220 MB. No child processes alive
  after completion; no leftover processes after normal exit or after
  terminating the app mid-run.
- Cancel journey: dry-run preview built, never executed, trash intact.
- Confirmed journey: recent list cleared, trash emptied, history truncated
  with file kept, `.ssh` tightened to 700, sentinels and symlink target
  untouched, plan replay blocked.
- Autostart disable/re-enable via user override verified.
- Metadata stripping verified on real JPEG (EXIF), PNG (text chunks), and
  DOCX (document properties); originals kept, copies re-inspected clean.
- All 7 views rendered at 760x540 with hamburger navigation and no
  horizontal overflow.

Reproduce with `python3 scripts/simulate.py` (needs `npm install` first).

## 7. deb packaging ran out of space in /tmp

- **Mistake:** electron-builder's fpm step failed with `ENOSPC` because
  `/tmp` is a small tmpfs and the unpacked Electron tree is large.
- **Solution:** build with `TMPDIR` pointed at a workspace directory with
  real disk space. The AppImage target succeeded first, which masked the
  cause until the deb log was captured in full.
