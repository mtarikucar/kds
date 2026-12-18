//! Lenient parsing of device rows coming from the web app and the backend.
//!
//! The settings page and `GET /api/hardware/config` describe a device as
//!
//! ```json
//! { "id": "…", "name": "Mutfak", "device_type": "THERMAL_PRINTER",
//!   "connection": { "connection_type": "Network",
//!                   "config": { "ip_address": "192.168.1.50", "port": 9100, "protocol": "Tcp" } } }
//! ```
//!
//! while `DeviceConfig` uses Rust enum names (`ThermalPrinter`) and an
//! internally tagged connection (`{ "type": "Network", "host": … }`). The two
//! never matched, so no LAN or USB device configured in the web app ever
//! reached the desktop app. This module accepts both spellings.

use super::device_config::{DeviceConfig, GlobalHardwareSettings, HardwareConfig};
use crate::hardware::connections::{ConnectionConfig, NetworkProtocol};
use crate::hardware::errors::{HardwareError, HardwareResult};
use crate::hardware::traits::DeviceType;
use serde_json::Value;

/// Device types the desktop app knows how to drive, in either spelling.
pub fn parse_device_type(raw: &str) -> DeviceType {
    let key: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_lowercase();
    match key.as_str() {
        "thermalprinter" | "printer" => DeviceType::ThermalPrinter,
        "cashdrawer" => DeviceType::CashDrawer,
        "restaurantpager" | "pager" => DeviceType::RestaurantPager,
        "barcodereader" | "barcode" => DeviceType::BarcodeReader,
        "customerdisplay" => DeviceType::CustomerDisplay,
        "kitchendisplay" => DeviceType::KitchenDisplay,
        "scaledevice" | "scale" => DeviceType::ScaleDevice,
        _ => DeviceType::Other(raw.to_string()),
    }
}

fn str_field<'a>(obj: &'a Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter()
        .find_map(|k| obj.get(*k).and_then(Value::as_str))
        .filter(|s| !s.trim().is_empty())
}

/// Numbers may arrive as JSON numbers or as strings typed into a form.
fn num_field(obj: &Value, keys: &[&str]) -> Option<u64> {
    keys.iter().find_map(|k| match obj.get(*k) {
        Some(Value::Number(n)) => n.as_u64(),
        Some(Value::String(s)) => {
            let s = s.trim();
            if let Some(hex) = s.strip_prefix("0x").or_else(|| s.strip_prefix("0X")) {
                u64::from_str_radix(hex, 16).ok()
            } else {
                s.parse().ok()
            }
        }
        _ => None,
    })
}

fn parse_protocol(obj: &Value) -> NetworkProtocol {
    match str_field(obj, &["protocol"]).map(str::to_ascii_lowercase) {
        Some(p) if p == "udp" => NetworkProtocol::Udp,
        _ => NetworkProtocol::Tcp,
    }
}

/// Parse a connection in either shape (see module docs).
pub fn parse_connection(conn: &Value) -> HardwareResult<ConnectionConfig> {
    // Already in the Rust shape.
    if conn.get("type").is_some() {
        if let Ok(c) = serde_json::from_value::<ConnectionConfig>(conn.clone()) {
            return Ok(c);
        }
    }

    let kind = str_field(conn, &["connection_type", "type"])
        .unwrap_or("Serial")
        .to_ascii_lowercase()
        .replace(['_', '-', ' '], "");
    let empty = Value::Object(Default::default());
    let cfg = conn
        .get("config")
        .or_else(|| conn.get("connection_config"))
        .unwrap_or(&empty);
    // Fields may sit inside `config` or directly on the connection object.
    let field = |keys: &[&str]| str_field(cfg, keys).or_else(|| str_field(conn, keys));
    let num = |keys: &[&str]| num_field(cfg, keys).or_else(|| num_field(conn, keys));
    let bad = |what: &str| HardwareError::InvalidConfiguration(what.to_string());

    match kind.as_str() {
        "network" | "lan" | "ethernet" | "wifi" | "tcp" => {
            let host = field(&["host", "ip_address", "ip", "address"])
                .ok_or_else(|| bad("Ağ cihazı için IP adresi gerekli"))?;
            let port = num(&["port"]).unwrap_or(9100);
            Ok(ConnectionConfig::Network {
                host: host.trim().to_string(),
                port: u16::try_from(port).map_err(|_| bad("Port 0-65535 arasında olmalı"))?,
                protocol: if cfg.get("protocol").is_some() {
                    parse_protocol(cfg)
                } else {
                    parse_protocol(conn)
                },
                timeout_ms: num(&["timeout_ms"]),
            })
        }
        "usbhid" | "hid" => Ok(ConnectionConfig::UsbHid {
            vendor_id: num(&["vendor_id", "vid"])
                .and_then(|v| u16::try_from(v).ok())
                .ok_or_else(|| bad("USB cihazı için vendor_id gerekli"))?,
            product_id: num(&["product_id", "pid"])
                .and_then(|v| u16::try_from(v).ok())
                .ok_or_else(|| bad("USB cihazı için product_id gerekli"))?,
            serial_number: field(&["serial_number"]).map(str::to_string),
        }),
        "bluetooth" | "ble" => Ok(ConnectionConfig::Bluetooth {
            device_address: field(&["device_address", "address"])
                .ok_or_else(|| bad("Bluetooth cihazı için adres gerekli"))?
                .to_string(),
            device_name: field(&["device_name"]).map(str::to_string),
            service_uuid: field(&["service_uuid"]).map(str::to_string),
        }),
        _ => {
            // Serial (COM port / USB-serial adapter).
            let port = field(&["port", "serial_port", "path"])
                .ok_or_else(|| bad("Seri port (ör. COM3) gerekli"))?;
            Ok(ConnectionConfig::Serial {
                port: port.to_string(),
                baud_rate: num(&["baud_rate", "baud"])
                    .and_then(|v| u32::try_from(v).ok())
                    .unwrap_or(9600),
                data_bits: num(&["data_bits"]).and_then(|v| u8::try_from(v).ok()),
                stop_bits: num(&["stop_bits"]).and_then(|v| u8::try_from(v).ok()),
                parity: field(&["parity"]).map(str::to_string),
                timeout_ms: num(&["timeout_ms"]),
            })
        }
    }
}

/// Parse one device row in either shape.
pub fn parse_device(v: &Value) -> HardwareResult<DeviceConfig> {
    // Fast path: already exactly a DeviceConfig.
    if let Ok(d) = serde_json::from_value::<DeviceConfig>(v.clone()) {
        return Ok(d);
    }
    let bad = |what: &str| HardwareError::InvalidConfiguration(what.to_string());
    let id = str_field(v, &["id"]).ok_or_else(|| bad("Cihaz kimliği (id) yok"))?;
    let name = str_field(v, &["name", "provider"]).unwrap_or(id);
    let device_type = parse_device_type(
        str_field(v, &["device_type", "integrationType", "type"]).unwrap_or("THERMAL_PRINTER"),
    );
    let connection = parse_connection(
        v.get("connection")
            .ok_or_else(|| bad("Cihazın bağlantı bilgisi yok"))?,
    )?;
    Ok(DeviceConfig {
        id: id.to_string(),
        name: name.to_string(),
        device_type,
        enabled: v.get("enabled").and_then(Value::as_bool).unwrap_or(true),
        connection,
        settings: v
            .get("settings")
            .cloned()
            .filter(Value::is_object)
            .unwrap_or_else(|| Value::Object(Default::default())),
        auto_connect: v
            .get("auto_connect")
            .and_then(Value::as_bool)
            .unwrap_or(true),
        priority: v
            .get("priority")
            .and_then(Value::as_i64)
            .and_then(|p| i32::try_from(p).ok())
            .unwrap_or(0),
        metadata: Default::default(),
    })
}

/// Parse the `GET /api/hardware/config` body. A row that can't be parsed is
/// skipped (and logged) so one bad device doesn't take the rest down.
pub fn parse_hardware_config(v: &Value) -> HardwareConfig {
    let devices = v
        .get("devices")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .filter_map(|row| match parse_device(row) {
                    Ok(d) => Some(d),
                    Err(e) => {
                        tracing::warn!("Skipping hardware row {:?}: {}", row.get("id"), e);
                        None
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    let global_settings = v
        .get("global_settings")
        .and_then(|g| serde_json::from_value::<GlobalHardwareSettings>(g.clone()).ok())
        .unwrap_or_default();
    HardwareConfig {
        devices,
        global_settings,
        version: str_field(v, &["version"]).unwrap_or("1.0").to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_the_web_settings_shape_for_a_lan_printer() {
        let d = parse_device(&json!({
            "id": "abc", "name": "Mutfak", "device_type": "THERMAL_PRINTER",
            "enabled": true, "auto_connect": true,
            "connection": { "connection_type": "Network",
                            "config": { "ip_address": "192.168.1.50", "port": 9100, "protocol": "Tcp" } },
            "settings": {}
        }))
        .unwrap();
        assert_eq!(d.device_type, DeviceType::ThermalPrinter);
        match d.connection {
            ConnectionConfig::Network { host, port, .. } => {
                assert_eq!(host, "192.168.1.50");
                assert_eq!(port, 9100);
            }
            other => panic!("unexpected {:?}", other),
        }
    }

    #[test]
    fn parses_serial_with_string_numbers() {
        let c = parse_connection(&json!({
            "connection_type": "Serial", "config": { "port": "COM3", "baud_rate": "19200" }
        }))
        .unwrap();
        match c {
            ConnectionConfig::Serial {
                port, baud_rate, ..
            } => {
                assert_eq!(port, "COM3");
                assert_eq!(baud_rate, 19200);
            }
            other => panic!("unexpected {:?}", other),
        }
    }

    #[test]
    fn parses_hex_usb_ids() {
        let c = parse_connection(&json!({
            "connection_type": "UsbHid", "config": { "vendor_id": "0x04b8", "product_id": 3605 }
        }))
        .unwrap();
        match c {
            ConnectionConfig::UsbHid {
                vendor_id,
                product_id,
                ..
            } => {
                assert_eq!(vendor_id, 0x04b8);
                assert_eq!(product_id, 3605);
            }
            other => panic!("unexpected {:?}", other),
        }
    }

    #[test]
    fn accepts_the_rust_tagged_shape_too() {
        let c = parse_connection(&json!({
            "type": "Network", "host": "10.0.0.9", "port": 9100, "protocol": "Tcp", "timeout_ms": null
        }))
        .unwrap();
        assert!(matches!(c, ConnectionConfig::Network { .. }));
    }

    #[test]
    fn backend_body_without_global_settings_parses_and_skips_bad_rows() {
        let cfg = parse_hardware_config(&json!({
            "devices": [
                { "id": "p1", "name": "Kasa", "device_type": "THERMAL_PRINTER",
                  "connection": { "connection_type": "Network", "config": { "ip_address": "192.168.1.10" } } },
                { "id": "bad", "name": "Eksik", "device_type": "THERMAL_PRINTER",
                  "connection": { "connection_type": "Network", "config": {} } }
            ]
        }));
        assert_eq!(cfg.devices.len(), 1);
        assert!(cfg.global_settings.auto_reconnect);
        match &cfg.devices[0].connection {
            ConnectionConfig::Network { port, .. } => assert_eq!(*port, 9100),
            other => panic!("unexpected {:?}", other),
        }
    }

    #[test]
    fn caller_id_rows_become_other() {
        assert_eq!(
            parse_device_type("CALLER_ID"),
            DeviceType::Other("CALLER_ID".into())
        );
        assert_eq!(parse_device_type("CashDrawer"), DeviceType::CashDrawer);
    }
}
