//! Runs programs inside the unpacked Arch, through proot (no root rights on the phone).
//!
//! Android 10 and later start programs only from the app's library folder, so proot and its loader are
//! packed there as `libproot.so` and `libproot-loader.so`; everything inside Arch is then mapped by that loader.

use std::fs;
use std::io;
use std::os::unix::fs::symlink;
use std::path::PathBuf;
use std::process::Command;

use crate::server::Notes;

pub struct Arch {
    /// The app's library folder: proot, its loader and libraries.
    pub native: PathBuf,
    /// The app's own files: the Arch root, the stand-in /proc files, the log.
    pub files: PathBuf,
}

/// Android hides these from apps; programs such as Node, top and uptime read them.
const STAND_INS: [(&str, &str); 4] = [
    ("loadavg", "0.10 0.10 0.10 1/100 1000\n"),
    ("uptime", "1000.00 1000.00\n"),
    ("version", "Linux version 6.1.0-iiii (di) #1 SMP PREEMPT\n"),
    ("vmstat", "nr_free_pages 100000\npgpgin 0\npgpgout 0\npswpin 0\npswpout 0\n"),
];

impl Arch {
    pub fn root(&self) -> PathBuf {
        self.files.join("arch")
    }

    pub fn log(&self) -> PathBuf {
        self.files.join("di.log")
    }

    fn proc_dir(&self) -> PathBuf {
        self.files.join("proc")
    }

    /// Write the stand-in files. `cpus` is how many cores the phone has.
    pub fn prepare(&self, cpus: usize) -> io::Result<()> {
        fs::create_dir_all(self.proc_dir())?;
        fs::create_dir_all(self.files.join("tmp"))?;
        self.clear_left_over()?;
        for (name, text) in STAND_INS {
            fs::write(self.proc_dir().join(name), text)?;
        }
        let mut stat = String::from("cpu  1000 0 1000 100000 0 0 0 0 0 0\n");
        for n in 0..cpus.max(1) {
            stat += &format!("cpu{n} 100 0 100 10000 0 0 0 0 0 0\n");
        }
        stat += "intr 0\nctxt 0\nbtime 1700000000\nprocesses 1000\nprocs_running 1\nprocs_blocked 0\n";
        fs::write(self.proc_dir().join("stat"), stat)
    }

    /// Each proot keeps a folder `proot-<its number>-...` and leaves it behind when Android ends it hard.
    fn clear_left_over(&self) -> io::Result<()> {
        for entry in fs::read_dir(self.files.join("tmp"))?.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let number = name
                .strip_prefix("proot-")
                .and_then(|n| n.split('-').next()?.parse::<u32>().ok());
            if number.is_some_and(|n| !PathBuf::from(format!("/proc/{n}")).exists()) {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
        Ok(())
    }

    /// Arch's `/etc/localtime`, the way every Linux keeps it. A zone Arch does not know leaves it as it is.
    pub fn use_zone(&self, zone: &str) -> io::Result<()> {
        let known = self.root().join("usr/share/zoneinfo").join(zone);
        if zone.split('/').any(|part| part.is_empty() || part == "..") || !known.is_file() {
            return Ok(());
        }
        let next = self.root().join("etc/localtime.new");
        let _ = fs::remove_file(&next);
        symlink(format!("/usr/share/zoneinfo/{zone}"), &next)?;
        fs::rename(next, self.root().join("etc/localtime"))
    }

    /// Where the `di` command in Arch keeps its notes.
    pub fn di_notes(&self) -> Notes {
        Notes::of(&self.root().join("root/.di"))
    }

    /// A command that runs `program` inside Arch as its root user.
    pub fn command(&self, program: &[&str]) -> Command {
        let mut c = Command::new(self.native.join("libproot.so"));
        c.env_clear()
            .env("LD_LIBRARY_PATH", &self.native)
            .env("PROOT_LOADER", self.native.join("libproot-loader.so"))
            .env("PROOT_TMP_DIR", self.files.join("tmp"));
        c.args(["--kill-on-exit", "--link2symlink", "--sysvipc", "-0", "-L"]);
        c.arg("-r").arg(self.root());
        for bind in ["/dev", "/proc", "/sys", "/dev/urandom:/dev/random", "/proc/self/fd:/dev/fd"] {
            c.args(["-b", bind]);
        }
        c.arg("-b").arg(format!("{}:/dev/shm", self.files.join("tmp").display()));
        for name in STAND_INS.iter().map(|(n, _)| *n).chain(["stat"]) {
            let real = format!("/proc/{name}");
            if fs::read(&real).is_err() {
                c.arg("-b").arg(format!("{}:{real}", self.proc_dir().join(name).display()));
            }
        }
        c.args(["-w", "/root", "/usr/bin/env", "-i"]);
        c.args([
            "HOME=/root",
            "USER=root",
            "LANG=C.UTF-8",
            "TERM=xterm-256color",
            "COLORTERM=truecolor",
            "TMPDIR=/tmp",
            "DI_HOME=/root/.di",
            "PATH=/root/.local/bin:/usr/local/bin:/usr/bin",
            "STARSHIP_LOG=error",
            // adb's usual place, 127.0.0.1:5037, is open to every app on the phone, and with it the phone's shell.
            "ADB_SERVER_SOCKET=localfilesystem:/tmp/adb.sock",
            // The same for a model: whoever answers on the usual ports would tell di's chat what to do (scripts/di/chat.mjs).
            "DI_CHAT_ASK=keeper",
            "NODE_OPTIONS=--require=/opt/iiii/phone.cjs",
        ]);
        c.args(program);
        c
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn left_over_proot_folders_go_and_the_clock_follows_the_phone() {
        let files = std::env::temp_dir().join(format!("iiii-prepare-{}", std::process::id()));
        let arch = Arch {
            native: "/app/lib".into(),
            files: files.clone(),
        };
        let (gone, alive, other) = (
            "proot-4294967295-a".to_string(),
            format!("proot-{}-b", std::process::id()),
            "mine".to_string(),
        );
        for name in [&gone, &alive, &other] {
            fs::create_dir_all(files.join("tmp").join(name)).unwrap();
        }
        arch.prepare(2).unwrap();
        assert!(!files.join("tmp").join(gone).exists());
        assert!(files.join("tmp").join(alive).exists() && files.join("tmp").join(other).exists());

        fs::create_dir_all(files.join("arch/usr/share/zoneinfo/Asia")).unwrap();
        fs::create_dir_all(files.join("arch/etc")).unwrap();
        fs::write(files.join("arch/usr/share/zoneinfo/Asia/Yerevan"), "").unwrap();
        for zone in ["Asia/Yerevan", "Mars/Base", "../../etc/passwd", "/etc/passwd"] {
            arch.use_zone(zone).unwrap();
        }
        assert_eq!(
            fs::read_link(files.join("arch/etc/localtime")).unwrap(),
            PathBuf::from("/usr/share/zoneinfo/Asia/Yerevan")
        );
        fs::remove_dir_all(files).unwrap();
    }

    #[test]
    fn the_program_runs_through_the_packed_proot_and_sees_only_our_environment() {
        let arch = Arch {
            native: "/app/lib".into(),
            files: "/app/files".into(),
        };
        let c = arch.command(&["/usr/bin/fish", "-l"]);
        let args: Vec<_> = c.get_args().map(|a| a.to_string_lossy().into_owned()).collect();
        assert_eq!(c.get_program(), "/app/lib/libproot.so");
        assert!(args.windows(2).any(|w| w == ["-r", "/app/files/arch"]));
        assert_eq!(args[args.len() - 2..], ["/usr/bin/fish", "-l"]);
        let env_at = args.iter().position(|a| a == "/usr/bin/env").unwrap();
        assert_eq!(args[env_at + 1], "-i");
        assert!(c
            .get_envs()
            .any(|(k, v)| k == "PROOT_LOADER" && v.unwrap() == "/app/lib/libproot-loader.so"));
    }
}
