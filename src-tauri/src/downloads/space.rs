use std::path::Path;

/// Bytes free for the current user on the disk holding `path`, if the system
/// says. A download checks this before it starts.
pub fn available(path: &Path) -> Option<u64> {
    platform::space(path).map(|(free, _)| free)
}

/// Free and total bytes of the disk holding `path`, asked of that path
/// itself, so links and mapped drives report the disk they lead to.
pub fn free_and_total(path: &Path) -> Option<(u64, u64)> {
    platform::space(path)
}

#[cfg(windows)]
mod platform {
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    pub fn space(path: &Path) -> Option<(u64, u64)> {
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut free = 0u64;
        let mut total = 0u64;
        // SAFETY: a NUL-terminated path and valid out pointers.
        let ok = unsafe {
            GetDiskFreeSpaceExW(wide.as_ptr(), &mut free, &mut total, std::ptr::null_mut())
        };
        (ok != 0).then_some((free, total))
    }
}

#[cfg(unix)]
mod platform {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    pub fn space(path: &Path) -> Option<(u64, u64)> {
        let c_path = CString::new(path.as_os_str().as_bytes()).ok()?;
        // SAFETY: statvfs fills the zeroed struct for a valid C string.
        unsafe {
            let mut stats: libc::statvfs = std::mem::zeroed();
            (libc::statvfs(c_path.as_ptr(), &mut stats) == 0).then(|| {
                let unit = stats.f_frsize as u64;
                (stats.f_bavail as u64 * unit, stats.f_blocks as u64 * unit)
            })
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn reports_free_space_for_a_real_folder() {
        let free = super::available(&std::env::temp_dir());
        assert!(free.is_some_and(|bytes| bytes > 0));
    }
}
