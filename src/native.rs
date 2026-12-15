//! Windows pieces: folder picker, Explorer, known folders, the title bar,
//! one window at a time, and the job that ends ffmpeg when Fusion Music closes.

use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use windows_sys::Win32::Foundation::*;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

use crate::core::Host;

pub fn w(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

fn wpath(p: &Path) -> Vec<u16> {
    p.as_os_str().encode_wide().chain(Some(0)).collect()
}

fn com_init() {
    use windows::Win32::System::Com::*;
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
    }
}

fn known(id: &windows::core::GUID) -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{SHGetKnownFolderPath, KF_FLAG_DEFAULT};
    unsafe {
        let p = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
        let s = p.to_string().ok();
        CoTaskMemFree(Some(p.0 as *const _));
        s.map(PathBuf::from)
    }
}

pub struct NativeHost {
    pub hwnd: isize,
}

impl Host for NativeHost {
    fn pick_folder(&self, start: &Path) -> Option<PathBuf> {
        #[cfg(feature = "test-hooks")]
        if let Some(p) = std::env::var_os("FMP_TEST_FOLDER") {
            return if p.is_empty() { None } else { Some(PathBuf::from(p)) };
        }
        use windows::core::HSTRING;
        use windows::Win32::Foundation::HWND as WHWND;
        use windows::Win32::System::Com::*;
        use windows::Win32::UI::Shell::*;
        com_init();
        unsafe {
            let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
            let _ = d.SetTitle(&HSTRING::from("Choose a music folder"));
            if let Ok(o) = d.GetOptions() {
                let _ = d.SetOptions(o | FOS_PICKFOLDERS | FOS_PATHMUSTEXIST | FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR);
            }
            if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(&HSTRING::from(start.as_os_str()), None) {
                let _ = d.SetFolder(&item);
            }
            d.Show(WHWND(self.hwnd as _)).ok()?;
            let r = d.GetResult().ok()?;
            let p = r.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const _));
            s.map(PathBuf::from)
        }
    }

    fn open_playlist(&self) -> Option<PathBuf> {
        #[cfg(feature = "test-hooks")]
        if let Some(p) = std::env::var_os("FMP_TEST_M3U") {
            return Some(PathBuf::from(p));
        }
        use windows::core::{HSTRING, PCWSTR};
        use windows::Win32::Foundation::HWND as WHWND;
        use windows::Win32::System::Com::*;
        use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
        use windows::Win32::UI::Shell::*;
        com_init();
        unsafe {
            let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
            let (n, sp) = (HSTRING::from("Playlists (M3U)"), HSTRING::from("*.m3u;*.m3u8"));
            let _ = d.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(n.as_ptr()), pszSpec: PCWSTR(sp.as_ptr()) }]);
            let _ = d.SetTitle(&HSTRING::from("Import a playlist"));
            d.Show(WHWND(self.hwnd as _)).ok()?;
            let r = d.GetResult().ok()?;
            let p = r.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const _));
            s.map(PathBuf::from)
        }
    }

    fn save_playlist(&self, suggested: &str) -> Option<PathBuf> {
        #[cfg(feature = "test-hooks")]
        if let Some(p) = std::env::var_os("FMP_TEST_SAVE") {
            return Some(PathBuf::from(p).join(suggested));
        }
        use windows::core::{HSTRING, PCWSTR};
        use windows::Win32::Foundation::HWND as WHWND;
        use windows::Win32::System::Com::*;
        use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
        use windows::Win32::UI::Shell::*;
        com_init();
        unsafe {
            let d: IFileSaveDialog = CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER).ok()?;
            let (n, sp) = (HSTRING::from("Playlist (M3U8)"), HSTRING::from("*.m3u8"));
            let _ = d.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(n.as_ptr()), pszSpec: PCWSTR(sp.as_ptr()) }]);
            let _ = d.SetDefaultExtension(&HSTRING::from("m3u8"));
            let _ = d.SetFileName(&HSTRING::from(suggested));
            let _ = d.SetTitle(&HSTRING::from("Export the playlist"));
            if let Ok(o) = d.GetOptions() {
                let _ = d.SetOptions(o | FOS_OVERWRITEPROMPT | FOS_FORCEFILESYSTEM);
            }
            d.Show(WHWND(self.hwnd as _)).ok()?;
            let r = d.GetResult().ok()?;
            let p = r.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const _));
            s.map(PathBuf::from)
        }
    }

    fn show_file(&self, p: &Path) {
        use windows_sys::Win32::UI::Shell::{ILCreateFromPathW, ILFree, SHOpenFolderAndSelectItems};
        com_init();
        let t = wpath(p);
        unsafe {
            let pidl = ILCreateFromPathW(t.as_ptr());
            if pidl.is_null() {
                return;
            }
            SHOpenFolderAndSelectItems(pidl, 0, std::ptr::null(), 0);
            ILFree(pidl);
        }
    }

    fn music_dir(&self) -> PathBuf {
        known(&windows::Win32::UI::Shell::FOLDERID_Music).unwrap_or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_default().join("Music"))
    }

    fn downloads_dirs(&self) -> Vec<PathBuf> {
        [windows::Win32::UI::Shell::FOLDERID_Downloads].iter().filter_map(known).collect()
    }

    fn look_window(&self, r: &serde_json::Value) {
        let dark = r["dark"].as_bool().unwrap_or(true);
        let cap = r["surface"].as_str().and_then(crate::look::rgb);
        let txt = r["ink"].as_str().and_then(crate::look::rgb);
        title_bar(self.hwnd, dark, cap, txt);
    }
}

/// ffmpeg goes in this job; when ClipTune ends, Windows ends it too.
pub fn assign_to_job(pid: u32) {
    use windows_sys::Win32::System::JobObjects::*;
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};
    static JOB: OnceLock<isize> = OnceLock::new();
    let job = *JOB.get_or_init(|| unsafe {
        let j = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if j.is_null() {
            return 0;
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(j, JobObjectExtendedLimitInformation, &info as *const _ as _, std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32);
        j as isize
    });
    if job == 0 {
        return;
    }
    unsafe {
        let h = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
        if !h.is_null() {
            AssignProcessToJobObject(job as HANDLE, h);
            CloseHandle(h);
        }
    }
}

/// A second launch brings the first window forward instead.
pub fn single_instance() -> bool {
    use windows_sys::Win32::System::Threading::CreateMutexW;
    unsafe {
        let m = CreateMutexW(std::ptr::null(), 0, w("Local\\FusionMusic-single-instance").as_ptr());
        if !m.is_null() && GetLastError() == ERROR_ALREADY_EXISTS {
            let h = FindWindowW(std::ptr::null(), w("Fusion Music Pro").as_ptr());
            if !h.is_null() {
                ShowWindow(h, SW_RESTORE);
                SetForegroundWindow(h);
            }
            return false;
        }
    }
    true
}

pub fn fatal(msg: &str) {
    unsafe { MessageBoxW(std::ptr::null_mut(), w(msg).as_ptr(), w("Fusion Music Pro").as_ptr(), MB_ICONERROR) };
}

/// Title bar to match the look: dark mode, and on Windows 11 its exact colours.
pub fn title_bar(hwnd: isize, dark: bool, caption: Option<(u8, u8, u8)>, text: Option<(u8, u8, u8)>) {
    use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
    let cref = |(r, g, b): (u8, u8, u8)| (r as u32) | ((g as u32) << 8) | ((b as u32) << 16);
    unsafe {
        let h = hwnd as HWND;
        let d: i32 = dark as i32;
        DwmSetWindowAttribute(h, 20, &d as *const _ as _, 4);
        if let Some(c) = caption {
            let v = cref(c);
            DwmSetWindowAttribute(h, 35, &v as *const _ as _, 4);
            DwmSetWindowAttribute(h, 34, &v as *const _ as _, 4);
        }
        if let Some(t) = text {
            let v = cref(t);
            DwmSetWindowAttribute(h, 36, &v as *const _ as _, 4);
        }
    }
}

pub fn style_window(hwnd: isize, dark: bool) {
    use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
    unsafe {
        let h = hwnd as HWND;
        let pref: i32 = 2;
        DwmSetWindowAttribute(h, 33, &pref as *const _ as _, 4);
        let d: i32 = dark as i32;
        DwmSetWindowAttribute(h, 20, &d as *const _ as _, 4);
    }
}
