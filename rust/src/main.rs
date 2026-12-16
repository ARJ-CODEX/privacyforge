// PrivacyForge trace-size scanner by A.R.J.
// Usage: privacyforge-scan sizes <path>...
// Output: one JSON object per path: {"path":...,"bytes":N,"files":N}
// Symlinks are never followed. Unreadable entries are skipped, never fatal.
// Read-only: this helper never deletes or modifies anything.
use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

fn scan(root: &Path) -> (u64, u64) {
    // A regular file (not a symlink) reports its own size.
    if let Ok(meta) = fs::symlink_metadata(root) {
        if meta.file_type().is_symlink() {
            return (0, 0);
        }
        if meta.is_file() {
            return (meta.len(), 1);
        }
    }
    let mut bytes: u64 = 0;
    let mut files: u64 = 0;
    let mut stack: Vec<PathBuf> = vec![root.to_path_buf()];
    let mut guard: u64 = 0;
    while let Some(dir) = stack.pop() {
        guard += 1;
        if guard > 2_000_000 {
            break;
        }
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let ft = match entry.file_type() {
                Ok(f) => f,
                Err(_) => continue,
            };
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                stack.push(entry.path());
            } else if ft.is_file() {
                if let Ok(meta) = entry.metadata() {
                    bytes = bytes.saturating_add(meta.len());
                    files += 1;
                }
            }
        }
    }
    (bytes, files)
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 3 || args[1] != "sizes" {
        eprintln!("usage: privacyforge-scan sizes <path>...");
        return ExitCode::from(2);
    }
    if args.len() > 512 {
        eprintln!("too many paths");
        return ExitCode::from(2);
    }
    for p in &args[2..] {
        let (bytes, files) = scan(Path::new(p));
        println!(
            "{{\"path\":\"{}\",\"bytes\":{},\"files\":{}}}",
            json_escape(p),
            bytes,
            files
        );
    }
    ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn escapes_json() {
        assert_eq!(json_escape("a\"b\\c"), "a\\\"b\\\\c");
    }
    #[test]
    fn scans_temp_tree_and_skips_symlinks() {
        let dir = std::env::temp_dir().join(format!("pf-scan-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(dir.join("a.bin"), vec![0u8; 100]).unwrap();
        fs::write(dir.join("sub/b.bin"), vec![0u8; 300]).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc/passwd", dir.join("link")).unwrap();
        let (bytes, files) = scan(&dir);
        assert_eq!(bytes, 400);
        assert_eq!(files, 2);
        let (b2, f2) = scan(&dir.join("a.bin"));
        assert_eq!((b2, f2), (100, 1));
        let _ = fs::remove_dir_all(&dir);
    }
    #[test]
    fn missing_path_is_zero() {
        assert_eq!(scan(Path::new("/nonexistent-pf-path-xyz")), (0, 0));
    }
}
