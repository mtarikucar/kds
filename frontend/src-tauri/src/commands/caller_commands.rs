use crate::callerid::listener::CallerIdState;
use tauri::{AppHandle, State};

/// COM ports on this computer, for picking the caller-ID box or a serial
/// printer in the settings page.
#[tauri::command]
pub async fn list_serial_ports() -> Result<Vec<String>, String> {
    tokio_serial::available_ports()
        .map(|ports| ports.into_iter().map(|p| p.port_name).collect())
        .map_err(|e| e.to_string())
}

/// Start reading a caller-ID box on `port`. Replaces any running listener.
#[tauri::command]
pub async fn start_caller_id(
    port: String,
    baud_rate: Option<u32>,
    app: AppHandle,
    state: State<'_, CallerIdState>,
) -> Result<String, String> {
    if port.trim().is_empty() {
        return Err("Çağrı-ID için seri port seçilmeli".to_string());
    }
    state
        .start(app, port.clone(), baud_rate.unwrap_or(9600))
        .await;
    Ok(format!("Caller-ID listening on {}", port))
}

#[tauri::command]
pub async fn stop_caller_id(state: State<'_, CallerIdState>) -> Result<(), String> {
    state.stop().await;
    Ok(())
}

#[tauri::command]
pub async fn caller_id_running(state: State<'_, CallerIdState>) -> Result<bool, String> {
    Ok(state.running().await)
}
