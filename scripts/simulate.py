#!/usr/bin/env python3
"""PrivacyForge realistic-usage simulation by A.R.J.
Builds a large disposable fixture home, runs the real app in fixture-gated
self-test mode under Xvfb, checks results and zombie processes."""
import os, shutil, subprocess, sys, zipfile, json, time
from PIL import Image
from PIL.PngImagePlugin import PngInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIX = "/tmp/privacyforge-fixture-home"

def build_fixture():
    shutil.rmtree(FIX, ignore_errors=True)
    os.makedirs(FIX)
    open(os.path.join(FIX, ".privacyforge-fixture"), "w").write("fixture\n")
    # documents + sentinels + symlink target
    docs = os.path.join(FIX, "Documents"); os.makedirs(docs)
    open(os.path.join(docs, "keep-me.txt"), "w").write("keep\n")
    open(os.path.join(docs, "secret-target.txt"), "w").write("secret\n")
    # real JPEG with EXIF
    img = Image.new("RGB", (320, 240), (30, 30, 36))
    exif = Image.Exif(); exif[271] = "FixtureCam"; exif[272] = "Model X"
    img.save(os.path.join(docs, "photo.jpg"), exif=exif.tobytes())
    # real PNG with text metadata
    info = PngInfo(); info.add_text("Author", "Private Person"); info.add_text("GPS", "0,0")
    Image.new("RGB", (200, 150), (40, 34, 20)).save(os.path.join(docs, "image.png"), pnginfo=info)
    # real docx-like zip with properties
    with zipfile.ZipFile(os.path.join(docs, "doc.docx"), "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", "<w:document>hello fixture</w:document>")
        z.writestr("docProps/core.xml", "<cp:coreProperties><dc:creator>Private</dc:creator></cp:coreProperties>")
        z.writestr("docProps/app.xml", "<Properties><Company>Secret</Company></Properties>")
    # recent files: 120 entries incl hostile names
    share = os.path.join(FIX, ".local/share"); os.makedirs(share)
    entries = []
    for i in range(120):
        name = f"file-{i}.txt" if i else "evil-&lt;script&gt;-&quot;name&quot;.txt"
        entries.append(
            f'<bookmark href="file://{FIX}/Documents/{name}" visited="2026-12-01T10:00:00Z">'
            f'<info><metadata><bookmark:applications>'
            f'<bookmark:application name="Editor" exec="editor"/></bookmark:applications>'
            f'</metadata></info></bookmark>')
    open(os.path.join(share, "recently-used.xbel"), "w").write(
        '<?xml version="1.0"?><xbel>' + "".join(entries) + "</xbel>")
    # trash: 40 files + info + one symlink to sentinel
    tf = os.path.join(share, "Trash/files"); ti = os.path.join(share, "Trash/info")
    os.makedirs(tf); os.makedirs(ti)
    for i in range(40):
        name = f"trashed-{i}.bin" if i else 'hostile "quoted" <name>.bin'
        open(os.path.join(tf, name), "wb").write(b"x" * 2048)
        open(os.path.join(ti, name + ".trashinfo"), "w").write(
            f"[Trash Info]\nPath={FIX}/Documents/{name}\nDeletionDate=2026-12-01T10:00:00\n")
    os.symlink(os.path.join(docs, "secret-target.txt"), os.path.join(tf, "link-to-secret"))
    # histories: 3000 lines
    open(os.path.join(FIX, ".bash_history"), "w").write(
        "".join(f"command-{i} --flag value\n" for i in range(3000)))
    open(os.path.join(FIX, ".python_history"), "w").write("print(1)\n" * 200)
    # thumbnails: 800 files
    for sub in ("normal", "large"):
        d = os.path.join(FIX, ".cache/thumbnails", sub); os.makedirs(d)
        for i in range(400):
            open(os.path.join(d, f"thumb-{i}.png"), "wb").write(b"y" * 512)
    # browser cache: 1500 files + symlink child
    cache = os.path.join(FIX, ".cache/mozilla/profile/cache2")
    os.makedirs(cache)
    for i in range(1500):
        open(os.path.join(cache, f"entry-{i}"), "wb").write(b"z" * 1024)
    os.symlink(docs, os.path.join(FIX, ".cache/mozilla/evil-link"))
    # autostart: 4 entries
    auto = os.path.join(FIX, ".config/autostart"); os.makedirs(auto)
    for i in range(4):
        open(os.path.join(auto, f"app-{i}.desktop"), "w").write(
            f"[Desktop Entry]\nType=Application\nName=Fixture App {i}\n"
            f"Exec=/usr/bin/fixture-app-{i}\nComment=Starts at login\n")
    # sensitive dirs with loose permissions
    ssh = os.path.join(FIX, ".ssh"); os.makedirs(ssh)
    open(os.path.join(ssh, "id_fixture"), "w").write("not-a-real-key\n")
    os.chmod(ssh, 0o755)
    gnupg = os.path.join(FIX, ".gnupg"); os.makedirs(gnupg); os.chmod(gnupg, 0o700)
    print(f"fixture built at {FIX}")

def main():
    build_fixture()
    electron = os.path.join(ROOT, "node_modules/.bin/electron")
    env = dict(os.environ, HOME=FIX, ELECTRON_DISABLE_SANDBOX="1",
               PRIVACYFORGE_SELFTEST_HOME=FIX, XDG_CONFIG_HOME=os.path.join(FIX, ".config"),
               XDG_CACHE_HOME=os.path.join(FIX, ".cache"), XDG_DATA_HOME=os.path.join(FIX, ".local/share"))
    t0 = time.time()
    proc = subprocess.run(
        ["xvfb-run", "-a", "-s", "-screen 0 1280x900x24", electron, ".", "--selftest"],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=240)
    wall = round(time.time() - t0, 1)
    line = next((l for l in proc.stdout.splitlines() if l.startswith("SELFTEST")), "")
    print("exit", proc.returncode, "wall_s", wall)
    if not line:
        print(proc.stdout[-3000:]); print(proc.stderr[-3000:]); sys.exit(1)
    data = json.loads(line[len("SELFTEST "):])
    failed = [s for s in data["steps"] if not s["ok"]]
    for s in data["steps"]:
        print(("PASS" if s["ok"] else "FAIL"), s["name"], s["detail"][:120])
    print("score", data.get("score"), "engine", data.get("engine"),
          "timings", data.get("timings"), "memoryMB", data.get("memoryMB"),
          "childrenAlive", data.get("childrenAlive"))
    print("summary", data.get("summary"))
    # interrupt journey: start the app, terminate it, expect no leftovers
    proc2 = subprocess.Popen(
        ["xvfb-run", "-a", "-s", "-screen 0 1280x900x24", electron, ".", "--smoke"],
        cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    time.sleep(6)
    proc2.terminate()
    try:
        out2, _ = proc2.communicate(timeout=20)
    except subprocess.TimeoutExpired:
        proc2.kill(); out2, _ = proc2.communicate()
    print("interrupt exit", proc2.returncode)
    # zombie / leftover check
    time.sleep(1)
    ps = subprocess.run(["pgrep", "-af", "privacyforge|electron.*privacyforge"],
                        capture_output=True, text=True).stdout.strip()
    leftovers = [l for l in ps.splitlines() if "simulate.py" not in l and "pgrep" not in l]
    print("leftover processes:", leftovers or "none")
    if failed or leftovers:
        sys.exit(1)
    print("SIMULATION OK")

if __name__ == "__main__":
    main()
