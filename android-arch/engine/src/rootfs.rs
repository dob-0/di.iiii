//! Unpacks the packed Arch Linux (tar + zstd) into the app's own folder.
//!
//! Android lets an app neither own files as another user nor make hard links, so owners are dropped,
//! hard links become copies, and every file stays readable and writable by the app (proot shows root
//! inside). The unpack goes to `<dest>.partial` and is renamed at the end: a start that was cut off
//! never leaves half an Arch that looks whole.

use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::{symlink, PermissionsExt};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

struct Counted<'a, R> {
    inner: R,
    seen: &'a AtomicU64,
}

impl<R: Read> Read for Counted<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.seen.fetch_add(n as u64, Ordering::Relaxed);
        Ok(n)
    }
}

/// A path from the archive, kept inside the root: no `..`, never absolute.
fn inside(path: &Path) -> io::Result<PathBuf> {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::Normal(p) => out.push(p),
            Component::CurDir | Component::RootDir => {}
            _ => return Err(io::Error::other(format!("unsafe path in the archive: {}", path.display()))),
        }
    }
    Ok(out)
}

/// Unpack `packed` (a .tar.zst) to `dest`. `seen` counts the packed bytes read, for the progress line.
/// When it fails, what was unpacked goes again: a full phone gets its room back.
pub fn unpack(packed: impl Read, dest: &Path, seen: &AtomicU64) -> io::Result<()> {
    if dest.exists() {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            format!("{} is already there", dest.display()),
        ));
    }
    let partial = dest.with_file_name(format!("{}.partial", dest.file_name().unwrap_or_default().to_string_lossy()));
    if partial.exists() {
        fs::remove_dir_all(&partial)?;
    }
    fs::create_dir_all(&partial)?;
    let done = fill(packed, &partial, seen).and_then(|()| {
        // On the disk first, then the name: a phone that loses power never keeps a whole name on half the files.
        // SAFETY: syncfs reads nothing but the descriptor of a folder that is open here.
        if unsafe { libc::syncfs(File::open(&partial)?.as_raw_fd()) } != 0 {
            return Err(io::Error::last_os_error());
        }
        fs::rename(&partial, dest)
    });
    if done.is_err() {
        let _ = fs::remove_dir_all(&partial);
    }
    done
}

fn fill(packed: impl Read, partial: &Path, seen: &AtomicU64) -> io::Result<()> {
    let counted = Counted {
        inner: BufReader::with_capacity(1 << 20, packed),
        seen,
    };
    let plain = ruzstd::decoding::StreamingDecoder::new(counted).map_err(io::Error::other)?;
    let mut archive = tar::Archive::new(BufReader::with_capacity(1 << 20, plain));
    let mut hard_links = Vec::new();

    for entry in archive.entries()? {
        let mut entry = entry?;
        let rel = inside(&entry.path()?)?;
        let path = partial.join(&rel);
        let mode = entry.header().mode()? & 0o777;
        let kind = entry.header().entry_type();
        if kind.is_dir() {
            fs::create_dir_all(&path)?;
            fs::set_permissions(&path, fs::Permissions::from_mode(mode | 0o700))?;
            continue;
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        if kind.is_symlink() {
            let target = entry.link_name()?.ok_or_else(|| io::Error::other("a link with no target"))?;
            symlink(target, &path)?;
        } else if kind.is_hard_link() {
            let target = entry.link_name()?.ok_or_else(|| io::Error::other("a link with no target"))?;
            hard_links.push((partial.join(inside(&target)?), path));
        } else if kind.is_file() {
            let mut out = BufWriter::with_capacity(1 << 18, File::create(&path)?);
            io::copy(&mut entry, &mut out)?;
            out.flush()?;
            fs::set_permissions(&path, fs::Permissions::from_mode(mode | 0o600))?;
        }
        // Device nodes, pipes: an app may not make them, and /dev comes from the phone.
    }
    for (from, to) in hard_links {
        fs::copy(from, to)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("iiii-engine-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn header(kind: tar::EntryType, mode: u32, size: u64) -> tar::Header {
        let mut h = tar::Header::new_gnu();
        h.set_entry_type(kind);
        h.set_mode(mode);
        h.set_size(size);
        h
    }

    fn packed(build: impl FnOnce(&mut tar::Builder<Vec<u8>>)) -> Vec<u8> {
        let mut b = tar::Builder::new(Vec::new());
        build(&mut b);
        let plain = b.into_inner().unwrap();
        ruzstd::encoding::compress_to_vec(&plain[..], ruzstd::encoding::CompressionLevel::Fastest)
    }

    #[test]
    fn unpacks_files_links_and_closed_folders() {
        let zst = packed(|b| {
            b.append_data(&mut header(tar::EntryType::Directory, 0o555, 0), "etc", io::empty())
                .unwrap();
            b.append_data(&mut header(tar::EntryType::Regular, 0o000, 4), "etc/shadow", &b"lock"[..])
                .unwrap();
            b.append_data(&mut header(tar::EntryType::Regular, 0o755, 3), "usr/bin/tool", &b"run"[..])
                .unwrap();
            b.append_link(&mut header(tar::EntryType::Link, 0o755, 0), "usr/bin/twin", "usr/bin/tool")
                .unwrap();
            b.append_link(&mut header(tar::EntryType::Symlink, 0o777, 0), "bin", "usr/bin")
                .unwrap();
        });
        let dir = scratch("unpack");
        let seen = AtomicU64::new(0);
        unpack(&zst[..], &dir.join("arch"), &seen).unwrap();
        let at = |p: &str| dir.join("arch").join(p);
        assert_eq!(fs::read(at("etc/shadow")).unwrap(), b"lock");
        assert_eq!(fs::read(at("bin/twin")).unwrap(), b"run");
        assert_eq!(fs::metadata(at("usr/bin/twin")).unwrap().permissions().mode() & 0o111, 0o111);
        assert_eq!(fs::read_link(at("bin")).unwrap(), Path::new("usr/bin"));
        assert_eq!(seen.load(Ordering::Relaxed), zst.len() as u64);
        assert!(!dir.join("arch.partial").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_cut_off_archive_never_looks_whole() {
        let zst = packed(|b| {
            b.append_data(
                &mut header(tar::EntryType::Regular, 0o644, 900_000),
                "big",
                io::repeat(7).take(900_000),
            )
            .unwrap();
        });
        let dir = scratch("cut");
        assert!(unpack(&zst[..zst.len() / 2], &dir.join("arch"), &AtomicU64::new(0)).is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 0, "nothing of it stays");
        unpack(&zst[..], &dir.join("arch"), &AtomicU64::new(0)).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_arch_that_is_there_is_never_overwritten() {
        let dir = scratch("keep");
        fs::create_dir(dir.join("arch")).unwrap();
        fs::write(dir.join("arch/mine"), "work").unwrap();
        assert!(unpack(&packed(|_| ())[..], &dir.join("arch"), &AtomicU64::new(0)).is_err());
        assert_eq!(fs::read(dir.join("arch/mine")).unwrap(), b"work");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn paths_cannot_leave_the_root() {
        assert!(inside(Path::new("../x")).is_err());
        assert!(inside(Path::new("a/../../x")).is_err());
        assert_eq!(inside(Path::new("/etc/./hosts")).unwrap(), Path::new("etc/hosts"));
    }
}
