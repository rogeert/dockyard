//! Starting and stopping the llama-server process so that it never outlives
//! Dockyard: on Windows it joins a job object that kills it when Dockyard's
//! handle closes, crash included; on Linux it asks the kernel to kill it when
//! its parent dies. macOS has neither, so quit and panic handling stop it.

use std::ffi::OsString;
use std::io;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

pub fn spawn(binary: &Path, args: &[OsString]) -> io::Result<Child> {
    let mut command = Command::new(binary);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = binary.parent() {
        // Shared libraries sit beside the binary.
        command.current_dir(dir);
    }
    // Settings from the person's environment must not quietly change what
    // Dockyard asked for (llama.cpp reads LLAMA_ARG_* as defaults).
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("LLAMA_ARG_") {
            command.env_remove(key);
        }
    }
    platform::prepare(&mut command);
    let child = command.spawn()?;
    platform::adopt(&child);
    Ok(child)
}

/// Asks the server to exit, then kills it if it has not after `grace`.
pub fn stop(child: &mut Child, grace: Duration) {
    platform::ask_to_exit(child);
    let deadline = Instant::now() + grace;
    while Instant::now() < deadline {
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(windows)]
mod platform {
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::process::CommandExt;
    use std::process::{Child, Command};
    use std::sync::OnceLock;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
        SetInformationJobObject,
    };

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    /// The job lives as long as Dockyard: Windows closes its handle when the
    /// process ends for any reason, which kills every process in it.
    struct Job(isize);
    static JOB: OnceLock<Option<Job>> = OnceLock::new();

    fn job() -> Option<isize> {
        JOB.get_or_init(|| {
            // SAFETY: plain Win32 calls with valid arguments; the handle is
            // checked before use and deliberately never closed.
            unsafe {
                let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if handle.is_null() {
                    return None;
                }
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let ok = SetInformationJobObject(
                    handle,
                    JobObjectExtendedLimitInformation,
                    (&raw const info).cast(),
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                (ok != 0).then_some(Job(handle as isize))
            }
        })
        .as_ref()
        .map(|job| job.0)
    }

    pub fn prepare(command: &mut Command) {
        // No console window flashing up for a background server.
        command.creation_flags(CREATE_NO_WINDOW);
    }

    pub fn adopt(child: &Child) {
        if let Some(job) = job() {
            // SAFETY: both handles are valid for the duration of the call.
            unsafe {
                AssignProcessToJobObject(job as _, child.as_raw_handle() as _);
            }
        }
    }

    /// Windows has no gentle signal for a console-less process: stopping
    /// is a kill. llama-server keeps nothing on disk that this could corrupt.
    pub fn ask_to_exit(child: &mut Child) {
        let _ = child.kill();
    }
}

#[cfg(unix)]
mod platform {
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command};

    pub fn prepare(command: &mut Command) {
        #[cfg(target_os = "linux")]
        // SAFETY: prctl is async-signal-safe and touches only this child.
        unsafe {
            command.pre_exec(|| {
                libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL);
                Ok(())
            });
        }
        #[cfg(not(target_os = "linux"))]
        let _ = command;
    }

    pub fn adopt(_child: &Child) {}

    pub fn ask_to_exit(child: &mut Child) {
        if let Ok(pid) = i32::try_from(child.id()) {
            // SAFETY: sending a signal to our own child.
            unsafe {
                libc::kill(pid, libc::SIGTERM);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A command that would run for a minute if nothing stopped it.
    fn sleeper() -> (std::path::PathBuf, Vec<OsString>) {
        if cfg!(windows) {
            (
                "C:\\Windows\\System32\\ping.exe".into(),
                vec!["-n".into(), "60".into(), "127.0.0.1".into()],
            )
        } else {
            ("/bin/sleep".into(), vec!["60".into()])
        }
    }

    #[test]
    fn stops_a_running_child_within_the_grace_period() {
        let (binary, args) = sleeper();
        let mut child = spawn(&binary, &args).unwrap();
        let started = Instant::now();
        stop(&mut child, Duration::from_secs(5));
        assert!(child.try_wait().unwrap().is_some());
        assert!(started.elapsed() < Duration::from_secs(6));
    }
}
