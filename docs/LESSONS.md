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

## Back law (2026-12-17)

- **Lesson:** PrivacyForge closed its window with no Stay/Exit question, so a stray
  close could discard unsaved work or stop a running operation silently, and
  child-process cleanup on quit was fire-and-forget.
- **Fix:** the main process intercepts window `close` (`back-law.js`),
  asks Stay / Exit (stronger wording when the renderer reports unsaved
  changes or running work, or the main process knows work is running), and
  after a confirmed Exit runs cleanup and awaits it (SIGTERM, bounded wait,
  then SIGKILL for survivors) so no zombie/orphaned processes remain.
  Internal Back/navigation is immediate unless unsaved data or a running
  operation would be lost. Smoke/simulation runs bypass the prompt.
- **Reuse:** keep the renderer dirty/running report honest whenever a new
  editor or long operation is added, and cover the guard with
  `tests/back-law.test.mjs`.

## GameBoost-pattern audit (2026-12-17)

- **Spawn settle/kill:** `run()` settled only on `close` and timeout killed
  only the direct child, so a grandchild inheriting the stdout pipe could
  hang the wrapper and survive as an orphan. Fix: spawn `detached: true`
  (own process group), kill the group via `killChildTree`, settle on
  `exit` after a 500 ms pipe-drain grace (`watchChildExit`), plus a hard
  settle deadline after timeout. Same helpers in `back-law.js`; the exit
  cleanup bound timer is now cleared so it cannot keep the process alive.
- **Path guard:** lexical `path.resolve` allowlist checks plus a final
  `lstat` cannot see symlinked intermediate directories (for example
  `~/.cache` pointing outside home, or a directory swapped between scan
  and execute). Destructive actions now `realpath` the target (or its
  parent for a trashed symlink) and re-run the allowlist check against
  the real home. The old delete-children `/cache` suffix fallback was
  removed; every generated candidate is inside a trace root.
- **Read-back verification:** the metadata tool verified the in-memory
  cleaned buffer, not the file it wrote. It now reads the saved copy
  back, requires byte equality, and inspects the written bytes. The
  picked file is also re-checked for a symlink swap at strip time.
- **Checked, not present:** no crash-recovery journal or auto-revert
  timer exists to overwrite or silently no-op; CSP `style-src 'self'`
  was already respected (score ring uses CSSOM custom property, no
  inline style attributes).

## Visual overflow audit (2026-12-17)

- **Autostart modal command path overflowed (2026-12-17 overflow audit).**
  The confirmation modal paragraph had no wrap rule for unbroken command
  paths (5/55 checks failed at every size). Solution:
  `overflow-wrap:anywhere` on modal/preview/stat text, `min-width:0` on
  grid/score-wrap children, item metadata wraps, tabular numbers.
  Regression harness: `tools/ui-overflow.js` + `tools/ui-stub-preload.js`
  (55/55 pass after the fix).

## Permanent-test audit (2026-12-17, group C)

- **No main-process mutation claim:** cleanup execution, autostart
  toggles and metadata stripping could overlap and race the same paths.
  Fix: one shared synchronous claim in main, taken before any
  plan/token is consumed. Trash audit cap (400 items) now sets
  `trashTruncated` and the UI says the byte total covers only the
  first 400 instead of silently undercounting.
