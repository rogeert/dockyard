//! Live readings for Home and the tray panel: CPU, memory, the models drive,
//! the GPU and llama-server's own memory. A sampler thread runs only while a
//! window listens, once a second.
//!
//! GPU readings come from NVML for NVIDIA cards. Other vendors report
//! `gpu: None`, shown as unavailable rather than as zero.

use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use sysinfo::{Disks, Pid, ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::ipc::Channel;

const EVERY: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuSample {
    pub name: String,
    /// Percent of the last sample period the GPU was busy.
    pub load: u32,
    pub memory_used: u64,
    pub memory_total: u64,
    pub temperature: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSample {
    pub at_ms: u64,
    pub cpu_name: String,
    /// Percent across all cores.
    pub cpu: f32,
    pub memory_used: u64,
    pub memory_total: u64,
    pub disk_free: Option<u64>,
    pub disk_total: Option<u64>,
    pub gpu: Option<GpuSample>,
    /// Resident memory of the running llama-server, if one runs.
    pub server_memory: Option<u64>,
}

struct Inner {
    subscribers: Vec<(String, Channel<SystemSample>)>,
    running: bool,
    models_dir: Option<PathBuf>,
}

/// Starts sampling when the first window listens and stops after the last
/// one leaves, so an idle Dockyard costs nothing.
#[derive(Clone)]
pub struct SystemMonitor {
    inner: Arc<Mutex<Inner>>,
    /// The id of the llama-server to measure, read when sampling.
    server_pid: Arc<dyn Fn() -> Option<u32> + Send + Sync>,
}

impl SystemMonitor {
    pub fn new(server_pid: impl Fn() -> Option<u32> + Send + Sync + 'static) -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner {
                subscribers: Vec::new(),
                running: false,
                models_dir: None,
            })),
            server_pid: Arc::new(server_pid),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn connect(
        &self,
        window: &str,
        channel: Channel<SystemSample>,
        models_dir: Option<PathBuf>,
    ) {
        let start = {
            let mut inner = self.lock();
            inner.subscribers.retain(|(label, _)| label != window);
            inner.subscribers.push((window.to_owned(), channel));
            inner.models_dir = models_dir;
            !std::mem::replace(&mut inner.running, true)
        };
        if start {
            let monitor = self.clone();
            std::thread::Builder::new()
                .name("system sampler".into())
                .spawn(move || monitor.run())
                .ok();
        }
    }

    pub fn disconnect(&self, window: &str) {
        self.lock().subscribers.retain(|(label, _)| label != window);
    }

    fn run(&self) {
        let (Ok(mut system), Ok(mut disks)) = (System::new(), Disks::new()) else {
            self.lock().running = false;
            return;
        };
        let nvml = nvml_wrapper::Nvml::init().ok();
        // CPU usage needs two refreshes some time apart.
        system.refresh_cpu_usage();
        let cpu_name = {
            system.refresh_cpu_all();
            system
                .cpus()
                .first()
                .map(|cpu| cpu.brand().trim().to_owned())
                .unwrap_or_default()
        };
        let mut tick: u64 = 0;
        loop {
            std::thread::sleep(EVERY);
            let models_dir = {
                let mut inner = self.lock();
                if inner.subscribers.is_empty() {
                    inner.running = false;
                    return;
                }
                inner.models_dir.clone()
            };

            system.refresh_cpu_usage();
            system.refresh_memory();
            if tick.is_multiple_of(10) {
                disks.refresh(true);
            }
            tick += 1;
            let disk = models_dir.as_deref().and_then(|dir| {
                disks
                    .iter()
                    .filter(|d| dir.starts_with(d.mount_point()))
                    .max_by_key(|d| d.mount_point().as_os_str().len())
                    .map(|d| (d.available_space(), d.total_space()))
            });
            let server_memory = (self.server_pid)().and_then(|pid| {
                let pid = Pid::from_u32(pid);
                system.refresh_processes_specifics(
                    ProcessesToUpdate::Some(&[pid]),
                    true,
                    ProcessRefreshKind::nothing().with_memory(),
                );
                system.process(pid).map(|p| p.memory())
            });
            let sample = SystemSample {
                at_ms: SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map_or(0, |d| d.as_millis() as u64),
                cpu_name: cpu_name.clone(),
                cpu: system.global_cpu_usage(),
                memory_used: system.used_memory(),
                memory_total: system.total_memory(),
                disk_free: disk.map(|d| d.0),
                disk_total: disk.map(|d| d.1),
                gpu: nvml.as_ref().and_then(gpu_sample),
                server_memory,
            };
            let mut inner = self.lock();
            inner
                .subscribers
                .retain(|(_, channel)| channel.send(sample.clone()).is_ok());
        }
    }
}

/// The first NVIDIA GPU; llama-server uses device 0 unless told otherwise.
fn gpu_sample(nvml: &nvml_wrapper::Nvml) -> Option<GpuSample> {
    use nvml_wrapper::enum_wrappers::device::TemperatureSensor;
    let device = nvml.device_by_index(0).ok()?;
    let memory = device.memory_info().ok()?;
    Some(GpuSample {
        name: device.name().unwrap_or_else(|_| "NVIDIA GPU".into()),
        load: device.utilization_rates().map_or(0, |u| u.gpu),
        memory_used: memory.used,
        memory_total: memory.total,
        temperature: device.temperature(TemperatureSensor::Gpu).ok(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_this_machine() {
        let mut system = System::new().unwrap();
        system.refresh_memory();
        assert!(system.total_memory() > 0);
        // NVML may be missing; that must not panic.
        let _ = nvml_wrapper::Nvml::init()
            .ok()
            .as_ref()
            .and_then(gpu_sample);
    }
}
