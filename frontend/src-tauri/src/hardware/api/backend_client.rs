use crate::hardware::config::{DeviceConfig, HardwareConfig};
use crate::hardware::errors::{HardwareError, HardwareResult};
use reqwest::Client;

/// Client for fetching hardware configuration from backend API
pub struct BackendClient {
    client: Client,
    base_url: String,
    auth_token: Option<String>,
}

impl BackendClient {
    pub fn new(base_url: String) -> Self {
        Self {
            client: Client::new(),
            base_url: base_url.trim_end_matches('/').to_string(),
            auth_token: None,
        }
    }

    /// The hardware endpoints sit behind the JWT guard; without the
    /// signed-in user's token every call returned 401.
    pub fn with_auth_token(mut self, token: Option<String>) -> Self {
        self.auth_token = token.filter(|t| !t.is_empty());
        self
    }

    /// `path` is relative to the API root ("hardware/config"). The web app
    /// passes its API URL, which already ends in `/api`; appending another
    /// `/api` produced `/api/api/hardware/config` (404).
    pub(crate) fn endpoint(&self, path: &str) -> String {
        let path = path.trim_start_matches('/');
        if self.base_url.ends_with("/api") {
            format!("{}/{}", self.base_url, path)
        } else {
            format!("{}/api/{}", self.base_url, path)
        }
    }

    fn authed(&self, req: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        match &self.auth_token {
            Some(t) => req.bearer_auth(t),
            None => req,
        }
    }

    /// Fetch hardware configuration from backend
    pub async fn fetch_hardware_config(&self) -> HardwareResult<HardwareConfig> {
        let url = self.endpoint("hardware/config");

        tracing::info!("Fetching hardware config from: {}", url);

        let response = self
            .authed(self.client.get(&url))
            .send()
            .await
            .map_err(|e| HardwareError::HttpError(e))?;

        if !response.status().is_success() {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            return Err(HardwareError::Unknown(format!("HTTP {}: {}", status, text)));
        }

        let body: serde_json::Value = response
            .json()
            .await
            .map_err(|e| HardwareError::HttpError(e))?;
        let config: HardwareConfig = crate::hardware::config::wire::parse_hardware_config(&body);

        tracing::info!(
            "Successfully fetched hardware config with {} devices",
            config.devices.len()
        );

        Ok(config)
    }

    /// Fetch configuration for a specific device
    pub async fn fetch_device_config(&self, device_id: &str) -> HardwareResult<DeviceConfig> {
        let url = self.endpoint(&format!("hardware/devices/{}", device_id));

        tracing::info!("Fetching device config from: {}", url);

        let response = self
            .authed(self.client.get(&url))
            .send()
            .await
            .map_err(|e| HardwareError::HttpError(e))?;

        if !response.status().is_success() {
            return Err(HardwareError::DeviceNotFound(device_id.to_string()));
        }

        let config: DeviceConfig = response
            .json()
            .await
            .map_err(|e| HardwareError::HttpError(e))?;

        Ok(config)
    }

    /// Update device status on backend
    pub async fn update_device_status(
        &self,
        device_id: &str,
        status: &serde_json::Value,
    ) -> HardwareResult<()> {
        let url = self.endpoint(&format!("hardware/devices/{}/status", device_id));

        tracing::debug!("Updating device status for {}", device_id);

        let response = self
            .authed(self.client.post(&url))
            .json(status)
            .send()
            .await
            .map_err(|e| HardwareError::HttpError(e))?;

        if !response.status().is_success() {
            tracing::warn!("Failed to update device status: HTTP {}", response.status());
        }

        Ok(())
    }

    /// Report device event to backend
    pub async fn report_device_event(
        &self,
        device_id: &str,
        event_type: &str,
        event_data: &serde_json::Value,
    ) -> HardwareResult<()> {
        let url = self.endpoint(&format!("hardware/devices/{}/events", device_id));

        let payload = serde_json::json!({
            "event_type": event_type,
            "data": event_data,
            "timestamp": chrono::Utc::now(),
        });

        tracing::debug!("Reporting device event: {} for {}", event_type, device_id);

        let response = self
            .authed(self.client.post(&url))
            .json(&payload)
            .send()
            .await
            .map_err(|e| HardwareError::HttpError(e))?;

        if !response.status().is_success() {
            tracing::warn!("Failed to report device event: HTTP {}", response.status());
        }

        Ok(())
    }

    /// Health check endpoint
    pub async fn health_check(&self) -> HardwareResult<bool> {
        let url = self.endpoint("health");

        match self.client.get(&url).send().await {
            Ok(response) => Ok(response.status().is_success()),
            Err(_) => Ok(false),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_backend_client_creation() {
        let client = BackendClient::new("http://localhost:3000".to_string());
        assert_eq!(client.base_url, "http://localhost:3000");
    }

    #[test]
    fn endpoint_does_not_double_the_api_prefix() {
        let web = BackendClient::new("https://hummytummy.com/api/".to_string());
        assert_eq!(
            web.endpoint("hardware/config"),
            "https://hummytummy.com/api/hardware/config"
        );
        let bare = BackendClient::new("http://localhost:3000".to_string());
        assert_eq!(
            bare.endpoint("/hardware/config"),
            "http://localhost:3000/api/hardware/config"
        );
    }
}
