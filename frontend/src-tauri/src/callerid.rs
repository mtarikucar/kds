//! Çağrı-ID: read the calling number from a caller-ID box on this computer.
//!
//! Restaurants in Turkey plug a caller-ID unit between the landline and the
//! PC so the till can show who is calling (and their past orders) before the
//! phone is picked up. Two families show up on the computer as a COM port
//! and can be read without vendor software:
//!
//! * USB/serial caller-ID boxes that print each call as a text line
//!   (`05321234567`, `CID:05321234567`, `RING 1 05321234567`, …), and
//! * voice/data modems with caller-ID support, which print
//!   `NMBR = 05321234567` once caller-ID reporting is switched on with
//!   `AT+VCID=1` (or `AT#CID=1` on older chipsets).
//!
//! Boxes that only speak through a vendor DLL over USB-HID (e.g. Artech
//! AD102) are not covered here.
//!
//! Every number seen is emitted to the web app as a `caller-id` event; the
//! web app forwards it to `POST /v1/caller/local-call`, which opens the
//! same caller popup as the cloud PBX integrations.

use std::time::{Duration, Instant};

/// Pull a phone number out of one line the device printed. Returns digits
/// (with a leading `+` if the device sent one), or `None` for lines that
/// carry no number (`RING`, `DATE = 1218`, `OK`, …).
pub fn extract_caller_number(line: &str) -> Option<String> {
    let upper = line.to_ascii_uppercase();
    // Modem formats: "NMBR = 0532…" / "NMBR=0532…". DATE/TIME lines are not numbers.
    if upper.starts_with("DATE") || upper.starts_with("TIME") || upper.starts_with("NAME") {
        return None;
    }
    if let Some(idx) = upper.find("NMBR") {
        let rest = &line[idx + 4..];
        let rest = rest.trim_start_matches([' ', '=', ':']);
        return longest_number(rest);
    }
    if upper.contains("PRIVATE") || upper.trim() == "P" || upper.trim() == "O" {
        return None;
    }
    longest_number(line)
}

/// A whole number written as one token (`03122223344`, `+905321234567`,
/// `0532-123-4567`) wins; otherwise the longest run of 7–15 digits where
/// spaces, dashes, dots and parentheses may split the groups
/// (`0532 123 45 67`). A leading `+` is kept.
fn longest_number(s: &str) -> Option<String> {
    let whole = s
        .split(|c: char| c.is_whitespace() || c == ':' || c == ',' || c == ';' || c == '/')
        .filter_map(|tok| {
            let plus = tok.starts_with('+');
            let digits: String = tok.chars().filter(char::is_ascii_digit).collect();
            let clean = tok
                .chars()
                .all(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | '.' | '(' | ')'));
            (clean && (10..=15).contains(&digits.len())).then(|| {
                if plus {
                    format!("+{}", digits)
                } else {
                    digits
                }
            })
        })
        .max_by_key(|n| n.len());
    if whole.is_some() {
        return whole;
    }
    grouped_number(s)
}

fn grouped_number(s: &str) -> Option<String> {
    let mut best: Option<String> = None;
    let mut cur = String::new();
    let mut plus = false;
    let flush = |cur: &mut String, plus: &mut bool, best: &mut Option<String>| {
        let n = cur.len();
        if (7..=15).contains(&n)
            && best
                .as_ref()
                .is_none_or(|b| b.trim_start_matches('+').len() < n)
        {
            *best = Some(if *plus {
                format!("+{}", cur)
            } else {
                cur.clone()
            });
        }
        cur.clear();
        *plus = false;
    };
    let chars: Vec<char> = s.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        if c.is_ascii_digit() {
            cur.push(c);
        } else if c == '+' && cur.is_empty() {
            plus = true;
        } else if matches!(c, ' ' | '-' | '.' | '(' | ')') && !cur.is_empty() {
            // Separator inside a number only if a digit follows soon.
            let next_digit = chars[i + 1..].iter().take(2).any(|n| n.is_ascii_digit());
            if !next_digit {
                flush(&mut cur, &mut plus, &mut best);
            }
        } else {
            flush(&mut cur, &mut plus, &mut best);
        }
    }
    flush(&mut cur, &mut plus, &mut best);
    best
}

/// Boxes repeat the number on every ring; report each call once.
pub struct Debounce {
    last: Option<(String, Instant)>,
    window: Duration,
}

impl Debounce {
    pub fn new(window: Duration) -> Self {
        Self { last: None, window }
    }

    pub fn accept(&mut self, number: &str, now: Instant) -> bool {
        if let Some((n, at)) = &self.last {
            if n == number && now.duration_since(*at) < self.window {
                return false;
            }
        }
        self.last = Some((number.to_string(), now));
        true
    }
}

pub mod listener {
    use super::{extract_caller_number, Debounce};
    use serde::Serialize;
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::sync::Mutex;
    use tokio::task::JoinHandle;
    use tokio_serial::SerialPortBuilderExt;

    #[derive(Clone, Serialize)]
    pub struct CallerIdEvent {
        pub phone: String,
        pub raw: String,
        pub port: String,
    }

    #[derive(Default)]
    pub struct CallerIdState {
        task: Mutex<Option<JoinHandle<()>>>,
    }

    impl CallerIdState {
        pub async fn stop(&self) {
            if let Some(handle) = self.task.lock().await.take() {
                handle.abort();
            }
        }

        pub async fn start(&self, app: AppHandle, port: String, baud_rate: u32) {
            self.stop().await;
            let handle = tokio::spawn(run(app, port, baud_rate));
            *self.task.lock().await = Some(handle);
        }

        pub async fn running(&self) -> bool {
            self.task
                .lock()
                .await
                .as_ref()
                .is_some_and(|h| !h.is_finished())
        }
    }

    /// Read the port forever; if it disappears (cable pulled), retry every
    /// five seconds so the box works again as soon as it is plugged back.
    async fn run(app: AppHandle, port: String, baud_rate: u32) {
        let mut debounce = Debounce::new(Duration::from_secs(20));
        loop {
            match tokio_serial::new(&port, baud_rate).open_native_async() {
                Ok(mut stream) => {
                    tracing::info!("Caller-ID listening on {}", port);
                    let _ = app.emit(
                        "caller-id-status",
                        serde_json::json!({ "port": port, "ok": true }),
                    );
                    // Harmless on plain caller-ID boxes; switches modems to
                    // caller-ID reporting.
                    let _ = stream.write_all(b"AT+VCID=1\r").await;
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    let _ = stream.write_all(b"AT#CID=1\r").await;

                    let mut buf = [0u8; 256];
                    let mut line = Vec::<u8>::new();
                    loop {
                        match stream.read(&mut buf).await {
                            Ok(0) => break,
                            Ok(n) => {
                                for &b in &buf[..n] {
                                    if b == b'\r' || b == b'\n' {
                                        if !line.is_empty() {
                                            let text = String::from_utf8_lossy(&line).to_string();
                                            line.clear();
                                            if let Some(phone) = extract_caller_number(&text) {
                                                if debounce.accept(&phone, Instant::now()) {
                                                    let _ = app.emit(
                                                        "caller-id",
                                                        CallerIdEvent {
                                                            phone,
                                                            raw: text,
                                                            port: port.clone(),
                                                        },
                                                    );
                                                }
                                            }
                                        }
                                    } else if line.len() < 512 {
                                        line.push(b);
                                    }
                                }
                            }
                            Err(e) => {
                                tracing::warn!("Caller-ID read error on {}: {}", port, e);
                                break;
                            }
                        }
                    }
                }
                Err(e) => {
                    tracing::warn!("Caller-ID could not open {}: {}", port, e);
                    let _ = app.emit(
                        "caller-id-status",
                        serde_json::json!({ "port": port, "ok": false, "error": e.to_string() }),
                    );
                }
            }
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_modem_nmbr_lines() {
        assert_eq!(
            extract_caller_number("NMBR = 05321234567").as_deref(),
            Some("05321234567")
        );
        assert_eq!(
            extract_caller_number("NMBR=3122223344").as_deref(),
            Some("3122223344")
        );
        assert_eq!(extract_caller_number("DATE = 1218"), None);
        assert_eq!(extract_caller_number("TIME = 2105"), None);
        assert_eq!(extract_caller_number("RING"), None);
        assert_eq!(extract_caller_number("OK"), None);
        assert_eq!(extract_caller_number("NMBR = P"), None);
    }

    #[test]
    fn reads_plain_box_lines() {
        assert_eq!(
            extract_caller_number("CID:05321234567").as_deref(),
            Some("05321234567")
        );
        assert_eq!(
            extract_caller_number("RING 0532 123 45 67").as_deref(),
            Some("05321234567")
        );
        assert_eq!(
            extract_caller_number("+90 532 123-45-67").as_deref(),
            Some("+905321234567")
        );
        assert_eq!(
            extract_caller_number("L1 18/12 21:05 03122223344").as_deref(),
            Some("03122223344")
        );
    }

    #[test]
    fn debounce_reports_each_call_once() {
        let mut d = Debounce::new(Duration::from_secs(20));
        let t0 = Instant::now();
        assert!(d.accept("0532", t0));
        assert!(!d.accept("0532", t0 + Duration::from_secs(4)));
        assert!(d.accept("0533", t0 + Duration::from_secs(5)));
        assert!(d.accept("0532", t0 + Duration::from_secs(40)));
    }
}
