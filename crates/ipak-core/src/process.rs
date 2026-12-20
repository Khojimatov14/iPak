//! Console-free child processes for the desktop app's background manager work.
use std::ffi::OsStr;
use tokio::process::Command;

pub(crate) fn command(program: impl AsRef<OsStr>) -> Command {
    let command = Command::new(program);
    #[cfg(windows)]
    {
        let mut command = command;
        // Piped stdio alone does not prevent a GUI parent's console child from
        // creating a terminal. This leaves output capture and GUI/UAC dialogs intact.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
        command
    }
    #[cfg(not(windows))]
    command
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::{io::Write, process::Stdio};

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetConsoleWindow() -> *mut std::ffi::c_void;
    }

    // A real console-subsystem child checks the Windows API instead of merely
    // asserting that a constant is set. It never runs a package manager.
    #[test]
    fn windows_console_probe() {
        let Ok(mode) = std::env::var("IPAK_TEST_CONSOLE_PROBE") else {
            return;
        };
        assert!(
            unsafe { GetConsoleWindow() }.is_null(),
            "Background child acquired a console window"
        );
        println!("ipak-probe-stdout");
        eprintln!("ipak-probe-stderr");
        std::io::stdout().flush().unwrap();
        std::io::stderr().flush().unwrap();
        if mode == "failure" {
            std::process::exit(7);
        }
    }

    #[tokio::test]
    async fn windows_background_child_has_no_console_and_keeps_output_and_exit_codes() {
        for (mode, expected) in [("success", 0), ("failure", 7)] {
            let output = command(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "process::tests::windows_console_probe",
                    "--nocapture",
                    "--test-threads=1",
                ])
                .env("IPAK_TEST_CONSOLE_PROBE", mode)
                .stdin(Stdio::null())
                .kill_on_drop(true)
                .output()
                .await
                .unwrap();
            assert_eq!(
                output.status.code(),
                Some(expected),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
            assert!(String::from_utf8_lossy(&output.stdout).contains("ipak-probe-stdout"));
            assert!(String::from_utf8_lossy(&output.stderr).contains("ipak-probe-stderr"));
        }
    }
}
