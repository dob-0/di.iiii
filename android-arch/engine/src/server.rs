//! Keeps di running inside Arch: starts it, starts it again when it ends unasked, and stops it cleanly.

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

/// In the environment of each di this engine starts, to know it again after the app was ended without it.
const MARK: &[u8] = b"IIII_ENGINE=di";
const ASK_TIMEOUT: Duration = Duration::from_millis(800);
/// A run this long counts as healthy: the next restart waits the shortest time again.
const HEALTHY_RUN: Duration = Duration::from_secs(60);

/// Seconds to wait before the n-th restart in a row: 1, 2, 4 ... 30.
fn wait_before(restart: u32) -> Duration {
    Duration::from_secs(1u64.checked_shl(restart).unwrap_or(30).min(30))
}

/// Does di answer on this port? `/iiii/alive` is the one address that needs no key (phone.cjs).
pub fn answers(port: u16) -> bool {
    let ask = || -> io::Result<bool> {
        let mut s = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), ASK_TIMEOUT)?;
        s.set_read_timeout(Some(ASK_TIMEOUT))?;
        s.write_all(b"GET /iiii/alive HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")?;
        let mut text = String::new();
        s.take(1024).read_to_string(&mut text)?;
        Ok(text.starts_with("HTTP/1.1 200") && text.contains("alive"))
    };
    ask().unwrap_or(false)
}

/// The two notes by which the `di` command in Arch tells what it does (`~/.di`, scripts/di/paths.mjs).
#[derive(Clone)]
pub struct Notes {
    /// The running server's number. `di down` removes it; a di that broke leaves it.
    pid: PathBuf,
    /// There while `di update` works: `{"pid": ...}`.
    update: PathBuf,
    /// The same, while start-di.mjs puts the di in place that an app update brought.
    taking: PathBuf,
}

impl Notes {
    pub fn of(di_home: &Path) -> Notes {
        Notes {
            pid: di_home.join("run/server.pid"),
            update: di_home.join("update.lock"),
            taking: di_home.join("run/taking"),
        }
    }

    /// `di update` stops di, switches it and starts the new one itself: keep out of its way until it is through.
    fn updating(&self) -> bool {
        at_work(&self.update)
    }

    pub fn busy(&self) -> bool {
        self.updating() || at_work(&self.taking)
    }

    /// End a di that was started by hand in Arch: it goes with the app, but closes its work first.
    fn end_by_hand(&self) {
        let Some(pid) = read_number(&self.pid) else { return };
        let ours = || fs::read(format!("/proc/{pid}/cmdline")).is_ok_and(|c| String::from_utf8_lossy(&c).contains("serverXR"));
        let end = Instant::now() + Duration::from_secs(8);
        if ours() {
            // SAFETY: kill has no memory effects; the number belongs to a di server at this moment.
            unsafe { libc::kill(pid, libc::SIGTERM) };
        }
        while ours() && Instant::now() < end {
            thread::sleep(Duration::from_millis(50));
        }
    }
}

/// Does the program still run that left this note, `{"pid": ...}`?
fn at_work(note: &Path) -> bool {
    let Ok(text) = fs::read_to_string(note) else { return false };
    let number = text
        .split("\"pid\":")
        .nth(1)
        .map(|t| t.trim_start().chars().take_while(char::is_ascii_digit).collect::<String>());
    number.is_some_and(|n| !n.is_empty() && Path::new("/proc").join(n).exists())
}

/// Takes [::1]:port without listening: whoever calls there is refused at once, and no other app can have it.
/// None on a phone without IPv6, where nobody can.
pub fn hold_ipv6(port: u16) -> io::Result<Option<OwnedFd>> {
    // SAFETY: plain socket calls with a zeroed, then filled address of the right size; the descriptor is owned at once.
    unsafe {
        let fd = libc::socket(libc::AF_INET6, libc::SOCK_STREAM | libc::SOCK_CLOEXEC, 0);
        if fd < 0 {
            return Ok(None);
        }
        let fd = OwnedFd::from_raw_fd(fd);
        let mut at: libc::sockaddr_in6 = std::mem::zeroed();
        at.sin6_family = libc::AF_INET6 as libc::sa_family_t;
        at.sin6_port = port.to_be();
        at.sin6_addr.s6_addr = Ipv6Addr::LOCALHOST.octets();
        let size = std::mem::size_of_val(&at) as libc::socklen_t;
        if libc::bind(fd.as_raw_fd(), (&raw const at).cast(), size) == 0 {
            return Ok(Some(fd));
        }
    }
    let e = io::Error::last_os_error();
    match e.kind() {
        io::ErrorKind::AddrNotAvailable => Ok(None),
        io::ErrorKind::AddrInUse => Err(io::Error::other(format!(
            "another app on this phone holds di's place (port {port})"
        ))),
        _ => Err(e),
    }
}

fn read_number(note: &Path) -> Option<i32> {
    fs::read_to_string(note).ok()?.trim().parse().ok().filter(|n| *n > 1)
}

#[derive(Default)]
struct Shared {
    stopping: bool,
    group: Option<i32>,
    restarts: u32,
    /// Stopped with `di down` in Arch: it stays down until the person wants it again (`again`, or `di up` in Arch).
    by_hand: bool,
}

/// The running di. Dropping it does not stop it; `stop` does.
pub struct Server {
    shared: Arc<(Mutex<Shared>, Condvar)>,
    keeper: Option<thread::JoinHandle<()>>,
    notes: Notes,
}

/// Waits for what happens to di, while the server itself stays free to be stopped.
pub struct Watch(Arc<(Mutex<Shared>, Condvar)>);

impl Shared {
    /// How often di had to be started again. None: somebody stopped it in Arch.
    fn restarts(&self) -> Option<u32> {
        (!self.by_hand).then_some(self.restarts)
    }
}

impl Watch {
    /// Sleeps as long as `restarts` says `seen`: true when that changed, false when the engine ends di.
    pub fn news(&self, seen: Option<u32>) -> bool {
        let (lock, bell) = &*self.0;
        let quiet = |s: &mut Shared| !s.stopping && s.restarts() == seen;
        !bell.wait_while(lock.lock().unwrap(), quiet).unwrap().stopping
    }
}

impl Server {
    /// `make` builds the start command anew for each start; `log` gets what di prints, fresh per app start.
    /// While `answers` is true a di is there already (`di up` or `di update` typed in Arch): no second one is started.
    pub fn start(
        make: impl Fn() -> Command + Send + 'static,
        answers: impl Fn() -> bool + Send + 'static,
        log: PathBuf,
        notes: Notes,
    ) -> io::Result<Server> {
        let note = log.with_extension("pid");
        end_left_over(&note);
        if !notes.updating() {
            notes.end_by_hand();
        }
        if let Ok(old) = fs::metadata(&log) {
            if old.len() > 0 {
                fs::rename(&log, log.with_extension("old.log"))?;
            }
        }
        let log = File::create(log)?;
        let shared = Arc::new((Mutex::new(Shared::default()), Condvar::new()));
        let (theirs, di) = (shared.clone(), notes.clone());
        let keeper = thread::Builder::new()
            .name("di-keeper".into())
            .spawn(move || keep(&make, &answers, log, &note, &di, &theirs))?;
        Ok(Server {
            shared,
            keeper: Some(keeper),
            notes,
        })
    }

    pub fn watch(&self) -> Watch {
        Watch(self.shared.clone())
    }

    pub fn restarts(&self) -> Option<u32> {
        self.shared.0.lock().unwrap().restarts()
    }

    /// The person wants the di back that was stopped in Arch.
    pub fn again(&self) {
        self.shared.0.lock().unwrap().by_hand = false;
        self.shared.1.notify_all();
    }

    /// Ask di to end (it closes its database), and only after 8 seconds end it hard, as `di down` does.
    pub fn stop(mut self) {
        let (lock, bell) = &*self.shared;
        let group = {
            let mut s = lock.lock().unwrap();
            s.stopping = true;
            bell.notify_all();
            s.group
        };
        let Some(keeper) = self.keeper.take() else { return };
        if let Some(group) = group {
            signal(group, libc::SIGTERM);
            let end = Instant::now() + Duration::from_secs(8);
            while !keeper.is_finished() && Instant::now() < end {
                thread::sleep(Duration::from_millis(50));
            }
            if !keeper.is_finished() {
                signal(group, libc::SIGKILL);
            }
        }
        let _ = keeper.join();
        self.notes.end_by_hand();
    }
}

/// Android may end the app without its di. That di holds the port with a key nobody knows any more: end it first.
fn end_left_over(note: &Path) {
    let Some(group) = read_number(note) else { return };
    // The number may belong to another program by now; ours is the one started with this same note beside it.
    let ours = || fs::read(format!("/proc/{group}/environ")).is_ok_and(|env| env.split(|b| *b == 0).any(|v| v == MARK));
    for (sig, patience) in [(libc::SIGTERM, 8), (libc::SIGKILL, 2)] {
        let end = Instant::now() + Duration::from_secs(patience);
        if ours() {
            signal(group, sig);
        }
        while ours() && Instant::now() < end {
            thread::sleep(Duration::from_millis(50));
        }
    }
}

fn signal(group: i32, sig: i32) {
    // SAFETY: kill has no memory effects; the group is one this engine started and has not yet waited for.
    unsafe { libc::kill(-group, sig) };
}

fn keep(
    make: &impl Fn() -> Command,
    answers: &impl Fn() -> bool,
    mut log: File,
    note: &Path,
    di: &Notes,
    shared: &(Mutex<Shared>, Condvar),
) {
    let (lock, bell) = shared;
    // Waits that long, or until the app stops di: then true.
    let stopped_within = |time: Duration| {
        let s = lock.lock().unwrap();
        bell.wait_timeout_while(s, time, |s| !s.stopping).unwrap().0.stopping
    };
    // `di down` in Arch: nothing runs until the person wants di again (`Server::again`) or `di up` in Arch brought it back.
    let stay_down = |log: &mut File| {
        let _ = writeln!(log, "[iiii] di was stopped in Arch");
        lock.lock().unwrap().by_hand = true;
        bell.notify_all();
        let down = |s: &mut Shared| !s.stopping && s.by_hand;
        let still_down = || {
            let s = lock.lock().unwrap();
            down(&mut bell.wait_timeout_while(s, Duration::from_secs(2), down).unwrap().0)
        };
        while still_down() && !answers() {}
        let mut s = lock.lock().unwrap();
        s.by_hand = false;
        s.restarts += 1;
        bell.notify_all();
    };
    let mut in_a_row = 0;
    loop {
        let mut by_hand = false;
        while di.updating() || answers() {
            by_hand = !di.updating();
            if stopped_within(Duration::from_secs(2)) {
                return;
            }
        }
        if by_hand && !di.pid.exists() {
            stay_down(&mut log);
            continue;
        }
        let began = Instant::now();
        let started = {
            let mut s = lock.lock().unwrap();
            if s.stopping {
                return;
            }
            let child = spawn(make(), &log);
            s.group = child.as_ref().ok().map(|c| c.id() as i32);
            if let Some(group) = s.group {
                let _ = fs::write(note, group.to_string());
                // di writes its own number over this one. Gone after the end: somebody stopped it on purpose.
                let _ = di.pid.parent().map(fs::create_dir_all);
                let _ = fs::write(&di.pid, group.to_string());
            }
            child
        };
        let how = match started {
            Ok(mut child) => child.wait().map_or_else(|e| e.to_string(), |s| s.to_string()),
            Err(e) => format!("could not start: {e}"),
        };
        let _ = writeln!(log, "[iiii] di ended: {how}");
        lock.lock().unwrap().group = None;
        if began.elapsed() > HEALTHY_RUN {
            in_a_row = 0;
        }
        if stopped_within(wait_before(in_a_row)) {
            return;
        }
        if !di.updating() && !di.pid.exists() && !answers() {
            stay_down(&mut log);
            in_a_row = 0;
            continue;
        }
        lock.lock().unwrap().restarts += 1;
        bell.notify_all();
        in_a_row += 1;
    }
}

fn spawn(mut command: Command, log: &File) -> io::Result<Child> {
    command
        .env("IIII_ENGINE", "di")
        .stdin(Stdio::null())
        .stdout(log.try_clone()?)
        .stderr(log.try_clone()?)
        .process_group(0)
        .spawn()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn sh(script: &str) -> impl Fn() -> Command + Send + 'static {
        let script = script.to_owned();
        move || {
            let mut c = Command::new("/bin/sh");
            c.args(["-c", &script]);
            c
        }
    }

    fn log(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("iiii-server-{}-{name}.log", std::process::id()))
    }

    fn notes(log: &Path) -> Notes {
        Notes::of(&log.with_extension("home"))
    }

    #[test]
    fn a_di_that_ends_unasked_is_started_again() {
        let path = log("again");
        let server = Server::start(sh("echo up; exit 3"), || false, path.clone(), notes(&path)).unwrap();
        thread::sleep(Duration::from_millis(1600));
        assert!(server.restarts().unwrap() >= 1);
        assert!(server.watch().news(Some(0)));
        let watch = server.watch();
        server.stop();
        assert!(!watch.news(Some(99)));
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.matches("up\n").count() >= 2, "{text}");
        assert!(text.contains("di ended: exit status: 3"), "{text}");
        clean(&path);
    }

    #[test]
    fn stop_lets_di_close_its_work_and_does_not_start_it_again() {
        let path = log("stop");
        let server = Server::start(
            sh("trap 'echo saved; exit 0' TERM; echo up; while :; do sleep 0.05; done"),
            || false,
            path.clone(),
            notes(&path),
        )
        .unwrap();
        thread::sleep(Duration::from_millis(300));
        let began = Instant::now();
        server.stop();
        assert!(began.elapsed() < Duration::from_secs(3));
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.contains("saved"), "{text}");
        assert_eq!(text.matches("up\n").count(), 1);
        clean(&path);
    }

    #[test]
    fn a_di_left_over_by_an_ended_app_is_stopped_before_a_new_one_starts() {
        let path = log("left");
        let first = Server::start(
            sh("trap 'exit 0' TERM; while :; do sleep 0.05; done"),
            || false,
            path.clone(),
            notes(&path),
        )
        .unwrap();
        thread::sleep(Duration::from_millis(200));
        let left = first.shared.0.lock().unwrap().group.unwrap();
        first.shared.0.lock().unwrap().stopping = true; // as if the app that watched it was gone
        let second = Server::start(sh("sleep 5"), || false, path.clone(), notes(&path)).unwrap();
        // The watcher still has to take note of the end.
        thread::sleep(Duration::from_millis(200));
        // SAFETY: signal 0 only asks whether the group is there.
        assert_eq!(unsafe { libc::kill(-left, 0) }, -1);
        second.stop();
        first.stop();
        clean(&path);
    }

    #[test]
    fn a_di_started_by_hand_is_not_doubled_and_is_replaced_when_it_ends() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let path = log("by-hand");
        let there = Arc::new(AtomicBool::new(true));
        let seen = there.clone();
        let note = notes(&path).pid;
        fs::create_dir_all(note.parent().unwrap()).unwrap();
        fs::write(&note, "4194999").unwrap();
        let server = Server::start(
            sh("echo up; sleep 9"),
            move || seen.load(Ordering::Relaxed),
            path.clone(),
            notes(&path),
        )
        .unwrap();
        thread::sleep(Duration::from_millis(300));
        assert_eq!(fs::read_to_string(&path).unwrap(), "");
        there.store(false, Ordering::Relaxed);
        thread::sleep(Duration::from_millis(2300));
        assert_eq!(fs::read_to_string(&path).unwrap(), "up\n");
        server.stop();
        clean(&path);
    }

    #[test]
    fn a_number_that_is_another_program_now_is_left_alone() {
        let path = log("other");
        let mut other = Command::new("sleep").arg("5").process_group(0).spawn().unwrap();
        fs::write(path.with_extension("pid"), other.id().to_string()).unwrap();
        end_left_over(&path.with_extension("pid"));
        assert!(other.try_wait().unwrap().is_none());
        other.kill().unwrap();
        other.wait().unwrap();
        clean(&path);
    }

    fn clean(log: &Path) {
        for end in ["log", "pid", "old.log"] {
            let _ = fs::remove_file(log.with_extension(end));
        }
        let _ = fs::remove_dir_all(log.with_extension("home"));
    }

    #[test]
    fn a_di_stopped_in_arch_stays_down_and_the_window_hears_of_it() {
        let path = log("down");
        let note = notes(&path).pid;
        // `di down`: the server ends, then its note goes.
        let server = Server::start(sh("echo up; sleep 0.3"), || false, path.clone(), notes(&path)).unwrap();
        let watch = server.watch();
        thread::sleep(Duration::from_millis(600));
        fs::remove_file(&note).unwrap();
        assert!(watch.news(Some(0)));
        assert_eq!(server.restarts(), None);
        thread::sleep(Duration::from_millis(1500));
        assert_eq!(fs::read_to_string(&path).unwrap().matches("up\n").count(), 1);
        // The person taps to have it back.
        server.again();
        assert!(watch.news(None));
        thread::sleep(Duration::from_millis(200));
        assert_eq!(fs::read_to_string(&path).unwrap().matches("up\n").count(), 2);
        server.stop();
        clean(&path);
    }

    #[test]
    fn a_di_started_and_stopped_by_hand_is_followed_both_ways() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let path = log("up-down");
        let note = notes(&path).pid;
        let there = Arc::new(AtomicBool::new(false));
        let seen = there.clone();
        let server = Server::start(
            sh("echo up; sleep 0.3"),
            move || seen.load(Ordering::Relaxed),
            path.clone(),
            notes(&path),
        )
        .unwrap();
        let watch = server.watch();
        thread::sleep(Duration::from_millis(600));
        fs::remove_file(&note).unwrap();
        assert!(watch.news(Some(0)));
        // `di up`: it answers, and has its own note.
        fs::write(&note, "4194999").unwrap();
        there.store(true, Ordering::Relaxed);
        assert!(watch.news(None));
        assert_eq!(server.restarts(), Some(1));
        // `di down` again.
        fs::remove_file(&note).unwrap();
        there.store(false, Ordering::Relaxed);
        assert!(watch.news(Some(1)));
        assert_eq!(server.restarts(), None);
        assert_eq!(fs::read_to_string(&path).unwrap().matches("up\n").count(), 1);
        server.stop();
        clean(&path);
    }

    #[test]
    fn while_di_updates_itself_the_engine_keeps_out_of_its_way() {
        let path = log("update");
        let lock = notes(&path).update;
        fs::create_dir_all(lock.parent().unwrap()).unwrap();
        fs::write(&lock, format!("{{\"pid\":{},\"start\":\"1\"}}", std::process::id())).unwrap();
        let server = Server::start(sh("echo up; sleep 9"), || false, path.clone(), notes(&path)).unwrap();
        thread::sleep(Duration::from_millis(400));
        assert_eq!(fs::read_to_string(&path).unwrap(), "");
        // An update that was cut off leaves its lock: its number is nobody's any more.
        fs::write(&lock, "{\"pid\":4194999,\"start\":\"1\"}").unwrap();
        thread::sleep(Duration::from_millis(2300));
        assert_eq!(fs::read_to_string(&path).unwrap(), "up\n");
        server.stop();
        clean(&path);
    }

    #[test]
    fn the_second_address_is_held_and_answers_nobody() {
        let free = TcpListener::bind((Ipv6Addr::LOCALHOST, 0)).unwrap();
        let port = free.local_addr().unwrap().port();
        assert!(hold_ipv6(port).is_err());
        drop(free);
        let held = hold_ipv6(port).unwrap();
        assert!(held.is_some());
        assert!(TcpListener::bind((Ipv6Addr::LOCALHOST, port)).is_err());
        assert!(TcpListener::bind((Ipv6Addr::UNSPECIFIED, port)).is_err());
        let refused = TcpStream::connect((Ipv6Addr::LOCALHOST, port)).unwrap_err();
        assert_eq!(refused.kind(), io::ErrorKind::ConnectionRefused);
        // di itself takes the other address as before.
        TcpListener::bind((Ipv4Addr::LOCALHOST, port)).unwrap();
    }

    #[test]
    fn waits_grow_and_stay_under_half_a_minute() {
        let waits: Vec<_> = [0, 1, 4, 5, 90].map(|n| wait_before(n).as_secs()).into();
        assert_eq!(waits, [1, 2, 16, 30, 30]);
    }

    #[test]
    fn only_di_counts_as_an_answer() {
        let other = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = other.local_addr().unwrap().port();
        let t = thread::spawn(move || {
            for body in ["HTTP/1.1 404 no\r\n\r\n", "HTTP/1.1 200 OK\r\n\r\nalive"] {
                let mut s = other.accept().unwrap().0;
                let _ = s.read(&mut [0; 512]);
                s.write_all(body.as_bytes()).unwrap();
            }
        });
        assert!(!answers(port));
        assert!(answers(port));
        t.join().unwrap();
        assert!(!answers(port));
    }
}
