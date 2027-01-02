//! A terminal: a program inside Arch on its own pseudo-terminal.

use std::fs::File;
use std::io;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::os::unix::process::CommandExt;
use std::process::{Child, Command};
use std::ptr;
use std::thread;
use std::time::{Duration, Instant};

fn size(cols: u16, rows: u16) -> libc::winsize {
    libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    }
}

/// Start `command` on a new terminal. Returns our end of it and the running program.
pub fn open(mut command: Command, cols: u16, rows: u16) -> io::Result<(OwnedFd, Child)> {
    let (mut ours, mut theirs): (RawFd, RawFd) = (-1, -1);
    let ws = size(cols, rows);
    // SAFETY: two valid out-pointers and a valid winsize; name and termios may be null.
    if unsafe {
        libc::openpty(
            &mut ours,
            &mut theirs,
            ptr::null_mut(),
            ptr::null_mut(),
            &ws as *const _ as *mut _,
        )
    } != 0
    {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: openpty just gave us both, nobody else holds them.
    let (ours, theirs) = unsafe { (OwnedFd::from_raw_fd(ours), File::from_raw_fd(theirs)) };
    // SAFETY: plain fcntl on a descriptor we own: our end must not leak into other programs.
    unsafe { libc::fcntl(ours.as_raw_fd(), libc::F_SETFD, libc::FD_CLOEXEC) };
    command.stdin(theirs.try_clone()?).stdout(theirs.try_clone()?).stderr(theirs);
    // SAFETY: setsid and ioctl are async-signal-safe; nothing is allocated between fork and exec.
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() < 0 || libc::ioctl(0, libc::TIOCSCTTY as _, 0) < 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let child = command.spawn()?;
    Ok((ours, child))
}

pub fn resize(fd: RawFd, cols: u16, rows: u16) -> io::Result<()> {
    let ws = size(cols, rows);
    // SAFETY: TIOCSWINSZ reads one winsize; a wrong fd only gives an error back.
    if unsafe { libc::ioctl(fd, libc::TIOCSWINSZ as _, &ws) } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

/// Tells what runs in the terminal that it goes away (an editor then keeps its work), again for each one below it,
/// and ends whoever is still there after two seconds.
pub fn end(fd: RawFd, mut child: Child) {
    let late = Instant::now() + Duration::from_secs(2);
    while Instant::now() < late {
        if !matches!(child.try_wait(), Ok(None)) {
            return;
        }
        // SAFETY: tcgetpgrp on a bad descriptor gives -1; only a real group is told.
        unsafe {
            let front = libc::tcgetpgrp(fd);
            if front > 1 {
                libc::kill(-front, libc::SIGHUP);
            }
        }
        thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn a_program_gets_a_real_terminal_of_the_asked_size() {
        let mut sh = Command::new("/bin/sh");
        sh.args(["-c", "test -t 0 && stty size"]);
        let (ours, mut child) = open(sh, 91, 37).unwrap();
        let (mut text, mut buf) = (String::new(), [0u8; 256]);
        let mut ours = File::from(ours);
        // Linux ends a closed terminal with EIO, not with end-of-file.
        while let Ok(n @ 1..) = ours.read(&mut buf) {
            text += &String::from_utf8_lossy(&buf[..n]);
        }
        assert!(child.wait().unwrap().success());
        assert_eq!(text.trim(), "37 91");
    }

    #[test]
    fn a_program_may_keep_its_work_when_its_terminal_goes_and_one_that_will_not_go_is_ended() {
        let note = std::env::temp_dir().join(format!("iiii-pty-{}", std::process::id()));
        let mut kind = Command::new("/bin/sh");
        kind.args([
            "-c",
            "trap 'echo kept > \"$0\"; exit' HUP; echo on; while :; do sleep 0.05; done",
        ])
        .arg(&note);
        let mut deaf = Command::new("/bin/sh");
        deaf.args(["-c", "trap '' HUP; echo on; while :; do sleep 0.05; done"]);
        for (program, at_most) in [(kind, 1500), (deaf, 3000)] {
            let (ours, child) = open(program, 80, 24).unwrap();
            let fd = ours.as_raw_fd();
            File::from(ours.try_clone().unwrap()).read_exact(&mut [0; 2]).unwrap();
            let began = Instant::now();
            end(fd, child);
            assert!(began.elapsed() < Duration::from_millis(at_most));
        }
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "kept\n");
        std::fs::remove_file(note).unwrap();
    }
}
