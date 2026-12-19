//! Starting and stopping the llama-server process so that it never outlives
//! Dockyard: on Windows it joins a job object that kills it when Dockyard's
//! handle closes, crash included; on Linux it asks the kernel to kill it when
//! its parent dies. macOS has neither, so quit and panic handling stop it,
//! and a leftover from a crash is cleared the next time Dockyard starts.

use std::ffi::OsString;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

struct SpawnRequest {
    binary: PathBuf,
    args: Vec<OsString>,
    env: Vec<(OsString, OsString)>,
    reply: mpsc::Sender<io::Result<Child>>,
}

/// Spawns children from one thread that lives as long as Dockyard. On Linux
/// the parent-death signal follows the thread that created the child, so a
/// short-lived worker thread would take the server down with it.
#[derive(Clone)]
pub struct Spawner {
    requests: mpsc::Sender<SpawnRequest>,
}

impl Spawner {
    pub fn new() -> Self {
        let (requests, incoming) = mpsc::channel::<SpawnRequest>();
        std::thread::Builder::new()
            .name("llama-server spawner".into())
            .spawn(move || {
                for request in incoming {
                    let _ = request
                        .reply
                        .send(spawn(&request.binary, &request.args, &request.env));
                }
            })
            .expect("the spawner thread could not be started");
        Self { requests }
    }

    #[cfg(test)]
    pub fn spawn(&self, binary: &Path, args: &[OsString]) -> io::Result<Child> {
        self.spawn_with_env(binary, args, &[])
    }

    /// Like `spawn`, with extra environment variables for the child.
    pub fn spawn_with_env(
        &self,
        binary: &Path,
        args: &[OsString],
        env: &[(OsString, OsString)],
    ) -> io::Result<Child> {
        let (reply, answer) = mpsc::channel();
        self.requests
            .send(SpawnRequest {
                binary: binary.to_path_buf(),
                args: args.to_vec(),
                env: env.to_vec(),
                reply,
            })
            .map_err(|_| io::Error::other("the spawner thread has stopped"))?;
        answer
            .recv()
            .map_err(|_| io::Error::other("the spawner thread has stopped"))?
    }
}

fn spawn(binary: &Path, args: &[OsString], env: &[(OsString, OsString)]) -> io::Result<Child> {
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
    command.envs(env.iter().map(|(k, v)| (k, v)));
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

/// Kills a process by id without touching any lock, for the panic hook.
pub fn kill_pid(pid: u32) {
    platform::kill_pid(pid);
}

/// The executable a process runs, used to confirm that a remembered process
/// id still belongs to llama-server before killing it.
pub fn exe_of(pid: u32) -> Option<PathBuf> {
    platform::exe_of(pid)
}

#[cfg(windows)]
mod platform {
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Child, Command};
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
        SetInformationJobObject,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
        QueryFullProcessImageNameW, TerminateProcess,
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

    pub fn kill_pid(pid: u32) {
        // SAFETY: the handle is checked and closed; TerminateProcess on a
        // process that already ended fails harmlessly.
        unsafe {
            let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if !handle.is_null() {
                TerminateProcess(handle, 1);
                CloseHandle(handle);
            }
        }
    }

    pub fn exe_of(pid: u32) -> Option<PathBuf> {
        // SAFETY: the buffer and its length match; the handle is closed.
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return None;
            }
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok =
                QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len);
            CloseHandle(handle);
            (ok != 0).then(|| PathBuf::from(String::from_utf16_lossy(&buf[..len as usize])))
        }
    }
}

#[cfg(unix)]
mod platform {
    #[cfg(target_os = "linux")]
    use std::os::unix::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Child, Command};

    pub fn prepare(command: &mut Command) {
        #[cfg(target_os = "linux")]
        {
            let parent = std::process::id() as libc::pid_t;
            // SAFETY: prctl and getppid are async-signal-safe and touch
            // only this child.
            unsafe {
                command.pre_exec(move || {
                    libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL);
                    // Dockyard may have died between fork and prctl.
                    if libc::getppid() != parent {
                        libc::_exit(1);
                    }
                    Ok(())
                });
            }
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

    pub fn kill_pid(pid: u32) {
        if let Ok(pid) = i32::try_from(pid) {
            // SAFETY: a plain signal; a stale id is checked by callers.
            unsafe {
                libc::kill(pid, libc::SIGKILL);
            }
        }
    }

    #[cfg(target_os = "linux")]
    pub fn exe_of(pid: u32) -> Option<PathBuf> {
        std::fs::read_link(format!("/proc/{pid}/exe")).ok()
    }

    #[cfg(target_os = "macos")]
    pub fn exe_of(pid: u32) -> Option<PathBuf> {
        let mut buf = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
        let pid = i32::try_from(pid).ok()?;
        // SAFETY: the buffer is as large as the call requires.
        let len = unsafe { libc::proc_pidpath(pid, buf.as_mut_ptr().cast(), buf.len() as u32) };
        (len > 0).then(|| {
            buf.truncate(len as usize);
            PathBuf::from(String::from_utf8_lossy(&buf).into_owned())
        })
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    pub fn exe_of(_pid: u32) -> Option<PathBuf> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A command that would run for a minute if nothing stopped it.
    pub fn sleeper() -> (PathBuf, Vec<OsString>) {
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
        let mut child = Spawner::new().spawn(&binary, &args).unwrap();
        let started = Instant::now();
        stop(&mut child, Duration::from_secs(5));
        assert!(child.try_wait().unwrap().is_some());
        assert!(started.elapsed() < Duration::from_secs(6));
    }

    #[test]
    fn kills_by_id_and_names_the_executable() {
        let (binary, args) = sleeper();
        let mut child = Spawner::new().spawn(&binary, &args).unwrap();
        let exe = exe_of(child.id()).unwrap();
        assert_eq!(
            exe.file_name().unwrap().to_ascii_lowercase(),
            binary.file_name().unwrap().to_ascii_lowercase()
        );
        kill_pid(child.id());
        let deadline = Instant::now() + Duration::from_secs(5);
        while child.try_wait().unwrap().is_none() {
            assert!(Instant::now() < deadline, "not killed");
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}
