//! Process-bound OS authorization. The application never receives a password.
#[cfg(unix)]
mod unix {
    use crate::operations::{plan, Request};
    use serde::{Deserialize, Serialize};
    use std::{
        io,
        os::{
            fd::AsRawFd,
            unix::fs::{MetadataExt, PermissionsExt},
        },
        path::{Path, PathBuf},
        process::Stdio,
    };
    use tokio::{
        io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader},
        net::{UnixListener, UnixStream},
        process::Command,
        sync::{mpsc, watch},
        time::{timeout, Duration},
    };
    const MAX_FRAME: usize = 65536;
    #[derive(Debug, Serialize, Deserialize)]
    #[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
    enum Message {
        Ready,
        Run {
            request: Request,
        },
        Cancel,
        Shutdown,
        Log {
            stream: String,
            text: String,
        },
        Exit {
            code: Option<i32>,
            cancelled: bool,
            error: Option<String>,
        },
    }
    async fn send(writer: &mut (impl AsyncWrite + Unpin), message: &Message) -> Result<(), String> {
        let mut data = serde_json::to_vec(message).map_err(|_| "Invalid administrator message")?;
        if data.len() > MAX_FRAME {
            return Err("Administrator message exceeded its limit".into());
        }
        data.push(b'\n');
        timeout(Duration::from_secs(5), writer.write_all(&data))
            .await
            .map_err(|_| "Administrator connection stalled")?
            .map_err(|_| "Administrator session disconnected".into())
    }
    // Pending bytes live outside the next() future, so select! cancellation cannot
    // discard a partially read control frame while logs arrive on another branch.
    struct Frames<R> {
        reader: BufReader<R>,
        pending: Vec<u8>,
    }
    impl<R: AsyncRead + Unpin> Frames<R> {
        fn new(read: R) -> Self {
            Self {
                reader: BufReader::new(read),
                pending: vec![],
            }
        }
        async fn next(&mut self) -> Result<Message, String> {
            loop {
                let bytes = self
                    .reader
                    .fill_buf()
                    .await
                    .map_err(|_| "Administrator session disconnected")?;
                if bytes.is_empty() {
                    return Err("Administrator session closed".into());
                }
                let count = bytes
                    .iter()
                    .position(|b| *b == b'\n')
                    .map_or(bytes.len(), |i| i + 1);
                if self.pending.len() + count > MAX_FRAME {
                    return Err("Administrator message exceeded its limit".into());
                }
                let done = bytes[count - 1] == b'\n';
                self.pending.extend_from_slice(&bytes[..count]);
                self.reader.consume(count);
                if done {
                    let bytes = std::mem::take(&mut self.pending);
                    return serde_json::from_slice(&bytes)
                        .map_err(|_| "Invalid administrator message".into());
                }
            }
        }
    }
    fn peer(stream: &UnixStream) -> Result<(u32, u32), String> {
        let fd = stream.as_raw_fd();
        #[cfg(target_os = "linux")]
        unsafe {
            let mut c: libc::ucred = std::mem::zeroed();
            let mut size = std::mem::size_of_val(&c) as libc::socklen_t;
            if libc::getsockopt(
                fd,
                libc::SOL_SOCKET,
                libc::SO_PEERCRED,
                &mut c as *mut _ as *mut _,
                &mut size,
            ) != 0
            {
                return Err("Could not verify administrator peer".into());
            }
            Ok((c.uid, c.pid as u32))
        }
        #[cfg(target_os = "macos")]
        unsafe {
            let (mut uid, mut gid, mut pid) = (0, 0, 0 as libc::pid_t);
            let mut size = std::mem::size_of_val(&pid) as libc::socklen_t;
            if libc::getpeereid(fd, &mut uid, &mut gid) != 0
                || libc::getsockopt(
                    fd,
                    libc::SOL_LOCAL,
                    libc::LOCAL_PEERPID,
                    &mut pid as *mut _ as *mut _,
                    &mut size,
                ) != 0
            {
                return Err("Could not verify administrator peer".into());
            }
            Ok((uid, pid as u32))
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        {
            let _ = fd;
            Err("Unsupported administrator platform".into())
        }
    }
    fn shell_quote(value: &str) -> String {
        format!("'{}'", value.replace('\'', "'\\''"))
    }
    fn apple_quote(value: &str) -> String {
        format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
    }
    fn mac_script(
        executable: &Path,
        socket: &Path,
        pid: u32,
        uid: u32,
        language: &str,
    ) -> Result<String, String> {
        let exe = executable.to_str().ok_or("Application path is not UTF-8")?;
        let socket = socket.to_str().ok_or("Session path is not UTF-8")?;
        let command = format!(
            "{} --ipak-session-broker {} {pid} {uid} >/dev/null 2>&1 &",
            shell_quote(exe),
            shell_quote(socket)
        );
        Ok(format!(
            "do shell script {} with administrator privileges with prompt {}",
            apple_quote(&command),
            apple_quote(&crate::localization::text(
                language,
                "native.authorization.prompt"
            ))
        ))
    }
    pub struct Session {
        reader: Frames<tokio::net::unix::OwnedReadHalf>,
        writer: tokio::net::unix::OwnedWriteHalf,
        _directory: tempfile::TempDir,
        _launcher: tokio::process::Child,
    }
    #[derive(Debug)]
    pub struct Outcome {
        pub code: Option<i32>,
        pub cancelled: bool,
        pub error: Option<String>,
    }
    impl Session {
        pub async fn authorize(
            cancel: &mut watch::Receiver<bool>,
            language: &str,
        ) -> Result<Self, String> {
            let directory = tempfile::Builder::new()
                .prefix("ipak-admin-")
                .tempdir_in("/tmp")
                .map_err(|_| "Could not create private administrator directory")?;
            std::fs::set_permissions(directory.path(), std::fs::Permissions::from_mode(0o700))
                .map_err(|_| "Could not protect session directory")?;
            let socket = directory.path().join("session.sock");
            let listener =
                UnixListener::bind(&socket).map_err(|_| "Could not open session socket")?;
            std::fs::set_permissions(&socket, std::fs::Permissions::from_mode(0o600))
                .map_err(|_| "Could not protect session socket")?;
            let exe =
                std::env::current_exe().map_err(|_| "Could not locate native session helper")?;
            let pid = std::process::id();
            let uid = unsafe { libc::geteuid() };
            let mut command = if cfg!(target_os = "macos") {
                let mut c = Command::new("/usr/bin/osascript");
                c.args(["-e", &mac_script(&exe, &socket, pid, uid, language)?]);
                c
            } else {
                let mut c = Command::new("/usr/bin/pkexec");
                c.arg("--disable-internal-agent")
                    .arg(&exe)
                    .arg("--ipak-session-broker")
                    .arg(&socket)
                    .arg(pid.to_string())
                    .arg(uid.to_string());
                c
            };
            let mut launcher=command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true).spawn().map_err(|_|"System authorization could not start. Linux needs polkit/pkexec and a desktop authentication agent.")?;
            let connection=timeout(Duration::from_secs(120),async {
                let mut launcher_done=false;
                let grace=tokio::time::sleep(Duration::from_secs(5));tokio::pin!(grace);
                loop {tokio::select! {
                    biased;
                    _=cancel.changed()=>return Err("System authorization cancelled. No package operation was submitted.".to_string()),
                    connection=listener.accept()=>{let(stream,_)=connection.map_err(|_|"Could not accept administrator session")?;if peer(&stream)?.0==0{return Ok(stream);}},
                    status=launcher.wait(),if !launcher_done=>{if !status.is_ok_and(|s|s.success()){return Err("System authorization was cancelled or denied.".into());}launcher_done=true;grace.as_mut().reset(tokio::time::Instant::now()+Duration::from_secs(5));}
                    _=&mut grace,if launcher_done=>return Err("System approved authorization, but the native helper did not connect.".into()),
                }}
            }).await.map_err(|_|"System authorization timed out")??;
            let (read, writer) = connection.into_split();
            let mut reader = Frames::new(read);
            if !matches!(
                timeout(Duration::from_secs(5), reader.next()).await,
                Ok(Ok(Message::Ready))
            ) {
                return Err("Administrator helper handshake failed".into());
            }
            Ok(Self {
                reader,
                writer,
                _directory: directory,
                _launcher: launcher,
            })
        }
        pub async fn run(
            &mut self,
            request: Request,
            cancel: &mut watch::Receiver<bool>,
            mut log: impl FnMut(&str, String),
        ) -> Result<Outcome, String> {
            send(&mut self.writer, &Message::Run { request }).await?;
            let mut stopping = false;
            let deadline = tokio::time::sleep(Duration::from_secs(8));
            tokio::pin!(deadline);
            loop {
                tokio::select! {
                    biased;
                    _=cancel.changed(),if !stopping=>{stopping=true;deadline.as_mut().reset(tokio::time::Instant::now()+Duration::from_secs(8));send(&mut self.writer,&Message::Cancel).await?;},
                    _=&mut deadline,if stopping=>return Err("Privileged cancellation timed out; the administrator connection was revoked. Check package state before retrying.".into()),
                    message=self.reader.next()=>match message?{Message::Log{stream,text}=>log(&stream,text),Message::Exit{code,cancelled,error}=>return Ok(Outcome{code,cancelled,error}),_=>return Err("Unexpected administrator response".into())}
                }
            }
        }
        pub async fn close(mut self) {
            let _ = send(&mut self.writer, &Message::Shutdown).await;
            let _ = self.writer.shutdown().await;
        }
    }
    pub fn trusted_command(request: &Request) -> Result<(PathBuf, Vec<String>), String> {
        let adapter = crate::managers::on_platform(&request.manager, std::env::consts::OS)?;
        let plan = plan(request)?;
        if !plan.requires_elevation {
            return Err("Manager is not permitted by the administrator helper".into());
        }
        let path = adapter
            .privileged_executable()
            .ok_or("Manager is not permitted by the administrator helper")?;
        let path = std::fs::canonicalize(path)
            .map_err(|_| "Root-owned manager executable was not found")?;
        for p in path.ancestors() {
            match p.metadata() {
                Ok(m) if m.uid() == 0 && m.mode() & 0o022 == 0 => (),
                _ => return Err("Manager path is not protected against non-root writes".into()),
            }
        }
        Ok((path, plan.args))
    }
    async fn output(
        mut reader: impl AsyncRead + Unpin,
        stream: &'static str,
        tx: mpsc::Sender<Message>,
    ) {
        use tokio::io::AsyncReadExt;
        let mut bytes = [0; 4096];
        while let Ok(n) = reader.read(&mut bytes).await {
            if n == 0 {
                break;
            }
            let text = String::from_utf8_lossy(&bytes[..n])
                .chars()
                .filter(|c| !c.is_control() || matches!(c, '\n' | '\r' | '\t'))
                .collect();
            if tx
                .send(Message::Log {
                    stream: stream.into(),
                    text,
                })
                .await
                .is_err()
            {
                break;
            }
        }
    }
    async fn stop(
        child: &mut tokio::process::Child,
        pid: Option<u32>,
    ) -> io::Result<std::process::ExitStatus> {
        if let Some(pid) = pid {
            unsafe {
                libc::kill(-(pid as i32), libc::SIGTERM);
            }
        }
        let result = timeout(Duration::from_secs(4), child.wait()).await;
        if let Some(pid) = pid {
            unsafe {
                libc::kill(-(pid as i32), libc::SIGKILL);
            }
        }
        match result {
            Ok(s) => s,
            Err(_) => {
                let _ = child.start_kill();
                child.wait().await
            }
        }
    }
    type Resolver = fn(&Request) -> Result<(PathBuf, Vec<String>), String>;
    async fn serve(stream: UnixStream, resolver: Resolver) -> Result<(), String> {
        let (read, mut writer) = stream.into_split();
        let mut reader = Frames::new(read);
        send(&mut writer, &Message::Ready).await?;
        loop {
            let request = match reader.next().await {
                Ok(Message::Run { request }) => request,
                Ok(Message::Shutdown) | Err(_) => return Ok(()),
                Ok(Message::Cancel) => continue,
                _ => return Err("Invalid administrator request".into()),
            };
            let (path, args) = match resolver(&request) {
                Ok(c) => c,
                Err(e) => {
                    send(
                        &mut writer,
                        &Message::Exit {
                            code: None,
                            cancelled: false,
                            error: Some(e),
                        },
                    )
                    .await?;
                    continue;
                }
            };
            let mut command = Command::new(path);
            command
                .args(args)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .kill_on_drop(true)
                .process_group(0)
                .env_clear()
                .env(
                    "PATH",
                    "/usr/bin:/bin:/usr/sbin:/sbin:/opt/local/bin:/opt/local/sbin",
                )
                .env(
                    "HOME",
                    if cfg!(target_os = "macos") {
                        "/var/root"
                    } else {
                        "/root"
                    },
                )
                .env("LC_ALL", "C")
                .env("TERM", "dumb");
            if let Some(adapter) = crate::managers::by_id(&request.manager) {
                adapter.environment().apply(&mut command);
            }
            let mut child = match command.spawn() {
                Ok(c) => c,
                Err(_) => {
                    send(
                        &mut writer,
                        &Message::Exit {
                            code: None,
                            cancelled: false,
                            error: Some("Could not start privileged manager".into()),
                        },
                    )
                    .await?;
                    continue;
                }
            };
            let pid = child.id();
            let (tx, mut rx) = mpsc::channel(32);
            let stdout = tokio::spawn(output(child.stdout.take().unwrap(), "stdout", tx.clone()));
            let stderr = tokio::spawn(output(child.stderr.take().unwrap(), "stderr", tx.clone()));
            drop(tx);
            let (mut cancelled, mut closed) = (false, false);
            let result = loop {
                tokio::select! {biased;
                    message=reader.next()=>{cancelled=true;closed = !matches!(message,Ok(Message::Cancel));break stop(&mut child,pid).await;},
                    result=child.wait()=>break result,
                    Some(message)=rx.recv()=>{if send(&mut writer,&message).await.is_err(){closed=true;cancelled=true;break stop(&mut child,pid).await;}}
                }
            };
            if !closed {
                let drain = async {
                    while let Some(message) = rx.recv().await {
                        send(&mut writer, &message).await?;
                    }
                    Ok::<(), String>(())
                };
                let _ = timeout(Duration::from_secs(2), drain).await;
            }
            stdout.abort();
            stderr.abort();
            if let Some(pid) = pid {
                unsafe {
                    libc::kill(-(pid as i32), libc::SIGKILL);
                }
            }
            if closed {
                return Ok(());
            }
            let code = result.as_ref().ok().and_then(|s| s.code());
            let error = result
                .err()
                .map(|_| "Could not wait for privileged manager".into());
            send(
                &mut writer,
                &Message::Exit {
                    code,
                    cancelled,
                    error,
                },
            )
            .await?;
        }
    }
    pub fn broker_entry(args: &[String]) -> Option<i32> {
        if args.get(1).map(String::as_str) == Some("--ipak-privileged-operation") {
            return Some(77);
        }
        if args.get(1).map(String::as_str) != Some("--ipak-session-broker") {
            return None;
        }
        if unsafe { libc::geteuid() } != 0 || args.len() != 5 {
            return Some(77);
        }
        let pid = match args[3].parse::<u32>() {
            Ok(p) if p > 1 => p,
            _ => return Some(64),
        };
        let uid = match args[4].parse::<u32>() {
            Ok(u) if u > 0 => u,
            _ => return Some(64),
        };
        let socket = Path::new(&args[2]);
        let metadata = match socket
            .parent()
            .and_then(|p| std::fs::symlink_metadata(p).ok())
        {
            Some(m) => m,
            None => return Some(77),
        };
        if metadata.uid() != uid || metadata.mode() & 0o077 != 0 || !metadata.is_dir() {
            return Some(77);
        }
        let runtime = match tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
        {
            Ok(r) => r,
            Err(_) => return Some(70),
        };
        let result = runtime.block_on(async {
            let stream = UnixStream::connect(socket)
                .await
                .map_err(|_| "Session owner is no longer listening")?;
            if peer(&stream) != (Ok((uid, pid))) {
                return Err("Session owner identity did not match".into());
            }
            serve(stream, trusted_command).await
        });
        Some(if result.is_ok() { 0 } else { 77 })
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        fn request() -> Request {
            Request {
                manager: "macports".into(),
                package: "jq".into(),
                action: crate::operations::Action::Install,
            }
        }
        fn fixture(r: &Request) -> Result<(PathBuf, Vec<String>), String> {
            Ok((
                "/bin/sh".into(),
                vec![
                    "-c".into(),
                    match r.package.as_str() {
                        "slow" => "echo started; sleep 30 & wait",
                        "fail" => "echo failure >&2; exit 9",
                        _ => "echo stdout; echo stderr >&2; exit 0",
                    }
                    .into(),
                ],
            ))
        }
        #[tokio::test]
        async fn reuses_one_authenticated_connection_for_multiple_operations() {
            let (client, server) = UnixStream::pair().unwrap();
            assert_eq!(peer(&client).unwrap().1, std::process::id());
            let task = tokio::spawn(serve(server, fixture));
            let (read, mut writer) = client.into_split();
            let mut reader = Frames::new(read);
            assert!(matches!(reader.next().await.unwrap(), Message::Ready));
            send(&mut writer, &Message::Cancel).await.unwrap();
            for package in ["jq", "fail", "jq"] {
                send(
                    &mut writer,
                    &Message::Run {
                        request: Request {
                            package: package.into(),
                            ..request()
                        },
                    },
                )
                .await
                .unwrap();
                let mut logs = 0;
                loop {
                    match reader.next().await.unwrap() {
                        Message::Log { .. } => logs += 1,
                        Message::Exit {
                            code,
                            cancelled,
                            error,
                        } => {
                            assert_eq!(code, Some(if package == "fail" { 9 } else { 0 }));
                            assert!(!cancelled);
                            assert!(error.is_none());
                            break;
                        }
                        _ => panic!("bad protocol"),
                    }
                }
                assert!(logs > 0);
            }
            send(&mut writer, &Message::Shutdown).await.unwrap();
            assert!(timeout(Duration::from_secs(2), task)
                .await
                .unwrap()
                .unwrap()
                .is_ok());
        }
        #[tokio::test]
        async fn cancel_is_handled_inside_the_privileged_broker() {
            let (client, server) = UnixStream::pair().unwrap();
            let task = tokio::spawn(serve(server, fixture));
            let (read, mut writer) = client.into_split();
            let mut reader = Frames::new(read);
            reader.next().await.unwrap();
            send(
                &mut writer,
                &Message::Run {
                    request: Request {
                        package: "slow".into(),
                        ..request()
                    },
                },
            )
            .await
            .unwrap();
            reader.next().await.unwrap();
            send(&mut writer, &Message::Cancel).await.unwrap();
            loop {
                if let Message::Exit { cancelled, .. } = reader.next().await.unwrap() {
                    assert!(cancelled);
                    break;
                }
            }
            send(&mut writer, &Message::Shutdown).await.unwrap();
            assert!(timeout(Duration::from_secs(6), task)
                .await
                .unwrap()
                .unwrap()
                .is_ok());
        }
        #[tokio::test]
        async fn owner_disconnect_stops_active_work_and_exits() {
            let (client, server) = UnixStream::pair().unwrap();
            let task = tokio::spawn(serve(server, fixture));
            let (read, mut writer) = client.into_split();
            let mut reader = Frames::new(read);
            reader.next().await.unwrap();
            send(
                &mut writer,
                &Message::Run {
                    request: Request {
                        package: "slow".into(),
                        ..request()
                    },
                },
            )
            .await
            .unwrap();
            reader.next().await.unwrap();
            drop(reader);
            drop(writer);
            assert!(timeout(Duration::from_secs(6), task)
                .await
                .unwrap()
                .unwrap()
                .is_ok());
        }
        #[test]
        fn rejects_general_commands_and_escapes_paths() {
            assert!(trusted_command(&Request {
                manager: "shell".into(),
                ..request()
            })
            .is_err());
            assert!(trusted_command(&Request {
                package: "--all".into(),
                ..request()
            })
            .is_err());
            assert_eq!(shell_quote("a'b"), "'a'\\''b'");
            let script = mac_script(
                Path::new("/a b/iPak"),
                Path::new("/tmp/a/socket"),
                123,
                501,
                "uz",
            )
            .unwrap();
            assert!(script.contains("with administrator privileges"));
            assert!(script.contains(&crate::localization::text(
                "uz",
                "native.authorization.prompt"
            )));
            let english = mac_script(
                Path::new("/a b/iPak"),
                Path::new("/tmp/a/socket"),
                123,
                501,
                "en",
            )
            .unwrap();
            assert!(english.contains(&crate::localization::text(
                "en",
                "native.authorization.prompt"
            )));
            assert!(!english.contains(&crate::localization::text(
                "uz",
                "native.authorization.prompt"
            )));
            assert_eq!(
                broker_entry(&["app".into(), "--ipak-privileged-operation".into()]),
                Some(77)
            );
        }
        #[tokio::test]
        async fn framing_is_bounded_and_cancellation_safe() {
            let (a, mut b) = tokio::io::duplex(MAX_FRAME + 10);
            let mut reader = Frames::new(a);
            b.write_all(b"{\"type\":").await.unwrap();
            assert!(timeout(Duration::from_millis(10), reader.next())
                .await
                .is_err());
            b.write_all(b"\"cancel\"}\n").await.unwrap();
            assert!(matches!(reader.next().await.unwrap(), Message::Cancel));
            b.write_all(&vec![b'x'; MAX_FRAME + 1]).await.unwrap();
            assert!(reader.next().await.is_err());
        }
    }
}
#[cfg(unix)]
pub use unix::*;
#[cfg(not(unix))]
pub fn broker_entry(args: &[String]) -> Option<i32> {
    if args
        .get(1)
        .is_some_and(|a| a == "--ipak-session-broker" || a == "--ipak-privileged-operation")
    {
        Some(77)
    } else {
        None
    }
}
