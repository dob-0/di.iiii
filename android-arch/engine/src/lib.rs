//! The engine of the iiii Android app. The Kotlin side only draws the window and holds Android's permissions.

pub mod arch;
pub mod pty;
pub mod rootfs;
pub mod server;

use std::collections::HashMap;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::os::fd::{FromRawFd, IntoRawFd, OwnedFd};
use std::path::PathBuf;
use std::process::Child;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;

use jni::objects::{JClass, JString};
use jni::sys::{jboolean, jint, jlong};
use jni::JNIEnv;

use arch::Arch;
use server::Server;

static UNPACKED: AtomicU64 = AtomicU64::new(0);
static ARCH: OnceLock<Arch> = OnceLock::new();
static SERVER: Mutex<Option<Server>> = Mutex::new(None);
static TERMINALS: OnceLock<Mutex<HashMap<i32, Child>>> = OnceLock::new();

fn terminals() -> &'static Mutex<HashMap<i32, Child>> {
    TERMINALS.get_or_init(Default::default)
}

fn arch() -> io::Result<&'static Arch> {
    ARCH.get().ok_or_else(|| io::Error::other("the engine has no folders yet"))
}

/// Errors reach Kotlin as an IOException with the same words.
fn or_throw<T: Default>(env: &mut JNIEnv, result: io::Result<T>) -> T {
    result.unwrap_or_else(|e| {
        let _ = env.throw_new("java/io/IOException", e.to_string());
        T::default()
    })
}

fn text(env: &mut JNIEnv, s: &JString) -> io::Result<String> {
    env.get_string(s).map(Into::into).map_err(io::Error::other)
}

#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_folders(mut env: JNIEnv, _: JClass, native: JString, files: JString) {
    let result = (|| {
        let arch = Arch {
            native: PathBuf::from(text(&mut env, &native)?),
            files: PathBuf::from(text(&mut env, &files)?),
        };
        arch.prepare(thread::available_parallelism().map_or(1, |n| n.get()))?;
        let _ = ARCH.set(arch);
        Ok(())
    })();
    or_throw(&mut env, result)
}

/// Unpack a packed part of the app to `to` (inside the app's files): `fd` is the package file, the
/// archive sits at `offset` in it, `len` bytes long.
#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_unpack(
    mut env: JNIEnv,
    _: JClass,
    fd: jint,
    offset: jlong,
    len: jlong,
    to: JString,
) {
    let result = (|| {
        // SAFETY: Kotlin detached this descriptor for us; we are its only owner and close it here.
        let mut packed = unsafe { File::from_raw_fd(fd) };
        packed.seek(SeekFrom::Start(offset as u64))?;
        UNPACKED.store(0, Ordering::Relaxed);
        let to = arch()?.files.join(text(&mut env, &to)?);
        rootfs::unpack(packed.take(len as u64), &to, &UNPACKED)
    })();
    or_throw(&mut env, result)
}

#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_unpacked(_: JNIEnv, _: JClass) -> jlong {
    UNPACKED.load(Ordering::Relaxed) as jlong
}

/// Arch's clock shows the phone's time zone, such as "Asia/Yerevan".
#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_useZone(mut env: JNIEnv, _: JClass, zone: JString) {
    let result = text(&mut env, &zone).and_then(|z| arch()?.use_zone(&z));
    or_throw(&mut env, result)
}

#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_startDi(mut env: JNIEnv, _: JClass, port: jint) {
    let result = (|| {
        let arch = arch()?;
        hold_second_address(port as u16)?;
        let mut server = SERVER.lock().unwrap();
        if server.is_none() {
            let make = move || arch.command(&["/bin/sh", "/opt/iiii/start-di.sh"]);
            std::fs::write(arch.root().join("opt/iiii/port"), format!("{port}\n"))?;
            *server = Some(Server::start(
                make,
                move || server::answers(port as u16),
                arch.log(),
                arch.di_notes(),
            )?);
        }
        Ok(())
    })();
    or_throw(&mut env, result)
}

/// The window asks for `diiii.localhost`, and a browser tries that at [::1] before 127.0.0.1, where di is. Another app
/// there would be handed the key. So the engine holds that place as long as the app lives, and answers nobody on it.
fn hold_second_address(port: u16) -> io::Result<()> {
    static HELD: Mutex<Option<OwnedFd>> = Mutex::new(None);
    let mut held = HELD.lock().unwrap();
    if held.is_none() {
        *held = server::hold_ipv6(port)?;
    }
    Ok(())
}

/// di copies the person's work or updates itself.
#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_busy(_: JNIEnv, _: JClass) -> jboolean {
    arch().is_ok_and(|a| a.di_notes().busy()).into()
}

#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_answers(_: JNIEnv, _: JClass, port: jint) -> jboolean {
    server::answers(port as u16).into()
}

/// How often di had to be started again since `startDi`; -1 when somebody stopped it in Arch.
#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_restarts(_: JNIEnv, _: JClass) -> jint {
    let server = SERVER.lock().unwrap();
    server.as_ref().map_or(0, |s| s.restarts().map_or(-1, |n| n as jint))
}

/// Sleeps as long as `restarts` says `seen` (true: it changed), or until the app ends di (false).
#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_news(_: JNIEnv, _: JClass, seen: jint) -> jboolean {
    let watch = SERVER.lock().unwrap().as_ref().map(Server::watch);
    watch.is_some_and(|w| w.news(u32::try_from(seen).ok())).into()
}

/// Start the di again that was stopped in Arch.
#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_again(_: JNIEnv, _: JClass) {
    if let Some(server) = SERVER.lock().unwrap().as_ref() {
        server.again();
    }
}

#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_stopDi(_: JNIEnv, _: JClass) {
    let server = SERVER.lock().unwrap().take();
    if let Some(server) = server {
        server.stop();
    }
}

/// Open a login shell in Arch. Returns our end of its terminal; Kotlin owns and closes it.
#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_openTerminal(mut env: JNIEnv, _: JClass, cols: jint, rows: jint) -> jint {
    let result = (|| {
        let (fd, child) = pty::open(arch()?.command(&["/usr/bin/fish", "-l"]), cols as u16, rows as u16)?;
        let fd = fd.into_raw_fd();
        terminals().lock().unwrap().insert(fd, child);
        Ok(fd)
    })();
    or_throw(&mut env, result)
}

#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_resizeTerminal(
    mut env: JNIEnv,
    _: JClass,
    fd: jint,
    cols: jint,
    rows: jint,
) {
    let result = pty::resize(fd, cols as u16, rows as u16);
    or_throw(&mut env, result)
}

/// Call before closing the terminal's descriptor: asks what runs in it to close, and ends it after two seconds.
#[no_mangle]
pub extern "system" fn Java_xyz_distudio_iiii_Engine_endTerminal(_: JNIEnv, _: JClass, fd: jint) {
    let child = terminals().lock().unwrap().remove(&fd);
    if let Some(child) = child {
        pty::end(fd, child);
    }
}
