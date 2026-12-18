use crate::hardware::{DeviceStatus, HardwareManager, KitchenOrderData, ReceiptData};
use tauri::State;
use tokio::sync::Mutex;

pub type HardwareManagerState<'a> = State<'a, Mutex<HardwareManager>>;

/// Initialize hardware system from backend
#[tauri::command]
pub async fn initialize_hardware(
    backend_url: String,
    // The signed-in user's access token; the hardware endpoints are behind
    // the JWT guard. Optional so an older web bundle still reaches here.
    auth_token: Option<String>,
    manager: HardwareManagerState<'_>,
) -> Result<String, String> {
    let mut mgr = manager.lock().await;

    // Tear the previous manager down FIRST: disconnect its devices and stop its
    // health-check loop. Without this, re-initialising leaked an open printer
    // connection/socket and a forever-running background task on every call
    // (the old manager was simply overwritten, never shut down).
    let _ = mgr.shutdown().await;

    // Set backend client
    *mgr = HardwareManager::new(mgr.event_emitter().clone())
        .with_backend_client(backend_url, auth_token);

    mgr.initialize_from_backend()
        .await
        .map_err(|e| e.to_string())?;

    let count = mgr.device_count().await;
    Ok(format!("Hardware initialized: {} devices", count))
}

/// Get all device statuses
#[tauri::command]
pub async fn list_devices(manager: HardwareManagerState<'_>) -> Result<Vec<DeviceStatus>, String> {
    let mgr = manager.lock().await;
    Ok(mgr.get_all_device_statuses().await)
}

/// Get status of a specific device
#[tauri::command]
pub async fn get_device_status(
    device_id: String,
    manager: HardwareManagerState<'_>,
) -> Result<DeviceStatus, String> {
    let mgr = manager.lock().await;
    mgr.get_device_status(&device_id)
        .await
        .map_err(|e| e.to_string())
}

/// Check if device exists
#[tauri::command]
pub async fn has_device(
    device_id: String,
    manager: HardwareManagerState<'_>,
) -> Result<bool, String> {
    let mgr = manager.lock().await;
    Ok(mgr.has_device(&device_id).await)
}

/// Print receipt on a specific printer
#[tauri::command]
pub async fn print_receipt(
    device_id: String,
    receipt: ReceiptData,
    manager: HardwareManagerState<'_>,
) -> Result<String, String> {
    let mgr = manager.lock().await;
    mgr.print_receipt(&device_id, &receipt)
        .await
        .map_err(|e| e.to_string())?;

    Ok(format!("Receipt printed on device {}", device_id))
}

/// Print kitchen order on a specific printer
#[tauri::command]
pub async fn print_kitchen_order(
    device_id: String,
    // The frontend invokes this command with the key `ticket` (it ships
    // Order.kitchenTicketSnapshot / KitchenTicketSnapshot). Tauri maps the
    // camelCased param name to the invoke key, so this param MUST be named
    // `ticket` (not `order`) or the IPC layer rejects every call with
    // "missing required key order" before the handler runs — silently
    // killing kitchen auto-print in the desktop build. Mirrors `receipt`
    // on print_receipt.
    ticket: KitchenOrderData,
    manager: HardwareManagerState<'_>,
) -> Result<String, String> {
    let mgr = manager.lock().await;
    mgr.print_kitchen_order(&device_id, &ticket)
        .await
        .map_err(|e| e.to_string())?;

    Ok(format!("Kitchen order printed on device {}", device_id))
}

/// Reconnect a specific device
#[tauri::command]
pub async fn reconnect_device(
    device_id: String,
    manager: HardwareManagerState<'_>,
) -> Result<String, String> {
    let mgr = manager.lock().await;
    mgr.reconnect_device(&device_id)
        .await
        .map_err(|e| e.to_string())?;

    Ok(format!("Device {} reconnected", device_id))
}

/// Shutdown hardware system
#[tauri::command]
pub async fn shutdown_hardware(manager: HardwareManagerState<'_>) -> Result<String, String> {
    let mgr = manager.lock().await;
    mgr.shutdown().await.map_err(|e| e.to_string())?;

    Ok("Hardware system shutdown".to_string())
}

/// Add (or replace) a device on this computer right after it is saved in
/// the settings page, so it works without restarting the app. Accepts the
/// settings-page shape as well as the internal one (see config::wire).
#[tauri::command]
pub async fn add_device(
    device: serde_json::Value,
    manager: HardwareManagerState<'_>,
) -> Result<String, String> {
    let config = crate::hardware::config::wire::parse_device(&device).map_err(|e| e.to_string())?;
    let mgr = manager.lock().await;
    mgr.register_device(&config)
        .await
        .map_err(|e| e.to_string())?;
    Ok(format!("Device {} added", config.id))
}

/// Disconnect and forget a device.
#[tauri::command]
pub async fn remove_device(
    device_id: String,
    manager: HardwareManagerState<'_>,
) -> Result<String, String> {
    let mgr = manager.lock().await;
    mgr.remove_device(&device_id)
        .await
        .map_err(|e| e.to_string())?;
    Ok(format!("Device {} removed", device_id))
}

/// Disconnect a device but keep it configured.
#[tauri::command]
pub async fn disconnect_device(
    device_id: String,
    manager: HardwareManagerState<'_>,
) -> Result<String, String> {
    let mgr = manager.lock().await;
    mgr.disconnect_device(&device_id)
        .await
        .map_err(|e| e.to_string())?;
    Ok(format!("Device {} disconnected", device_id))
}

/// Print a test page (printers) or reconnect (other devices).
#[tauri::command]
pub async fn test_device(
    device_id: String,
    manager: HardwareManagerState<'_>,
) -> Result<String, String> {
    let mgr = manager.lock().await;
    mgr.test_device(&device_id).await.map_err(|e| e.to_string())
}
