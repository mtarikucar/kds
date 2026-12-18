use crate::hardware::api::BackendClient;
use crate::hardware::config::{
    DeviceConfig, DeviceRegistry, GlobalHardwareSettings, HardwareConfig,
};
use crate::hardware::errors::{HardwareError, HardwareResult};
use crate::hardware::events::HardwareEventEmitter;
use crate::hardware::factory::DeviceFactory;
use crate::hardware::traits::{
    DeviceStatus, DeviceType, HardwareDevice, KitchenOrderData, PrinterDevice, ReceiptData,
    TextAlignment, TextStyle,
};
use std::sync::Arc;
use tokio::sync::RwLock;

/// Central hardware management system
pub struct HardwareManager {
    registry: DeviceRegistry,
    factory: Arc<DeviceFactory>,
    backend_client: Option<Arc<BackendClient>>,
    event_emitter: HardwareEventEmitter,
    global_settings: Arc<RwLock<GlobalHardwareSettings>>,
}

impl HardwareManager {
    pub fn new(event_emitter: HardwareEventEmitter) -> Self {
        let factory = DeviceFactory::new().with_event_emitter(event_emitter.clone());

        Self {
            registry: DeviceRegistry::new(),
            factory: Arc::new(factory),
            backend_client: None,
            event_emitter,
            global_settings: Arc::new(RwLock::new(GlobalHardwareSettings::default())),
        }
    }

    pub fn with_backend_client(mut self, base_url: String, auth_token: Option<String>) -> Self {
        self.backend_client = Some(Arc::new(
            BackendClient::new(base_url).with_auth_token(auth_token),
        ));
        self
    }

    /// Initialize hardware from backend API
    pub async fn initialize_from_backend(&mut self) -> HardwareResult<()> {
        let backend = self.backend_client.as_ref().ok_or_else(|| {
            HardwareError::InitializationError("Backend client not configured".to_string())
        })?;

        tracing::info!("Initializing hardware from backend...");

        // Fetch configuration
        let config = backend.fetch_hardware_config().await?;

        // Update global settings
        *self.global_settings.write().await = config.global_settings.clone();

        // Initialize devices
        self.initialize_from_config(&config).await?;

        tracing::info!(
            "Hardware initialization complete: {} devices registered",
            self.registry.device_count().await
        );

        Ok(())
    }

    /// Initialize hardware from configuration
    pub async fn initialize_from_config(&mut self, config: &HardwareConfig) -> HardwareResult<()> {
        let enabled_devices: Vec<_> = config.enabled_devices().into_iter().cloned().collect();

        tracing::info!("Initializing {} enabled devices", enabled_devices.len());

        for device_config in enabled_devices {
            if let Err(e) = self.register_device(&device_config).await {
                tracing::error!("Failed to set up device {}: {}", device_config.id, e);
            }
        }

        // Start health check loop if enabled
        let settings = self.global_settings.read().await;
        if settings.enable_health_checks {
            self.start_health_check_loop().await;
        }

        Ok(())
    }

    /// Start periodic health check loop
    async fn start_health_check_loop(&self) {
        let registry = self.registry.clone();
        let settings = Arc::clone(&self.global_settings);
        let event_emitter = self.event_emitter.clone();

        tokio::spawn(async move {
            loop {
                let interval = {
                    let s = settings.read().await;
                    if !s.enable_health_checks {
                        break;
                    }
                    s.health_check_interval_secs
                };

                tokio::time::sleep(tokio::time::Duration::from_secs(interval)).await;

                let device_ids = registry.list_device_ids().await;
                for device_id in device_ids {
                    if let Ok(device_arc) = registry.get_device(&device_id).await {
                        let mut device = device_arc.write().await;
                        match device.health_check().await {
                            Ok(health) => {
                                tracing::debug!("Device {} health: {:?}", device_id, health);
                            }
                            Err(e) => {
                                tracing::warn!("Health check failed for {}: {}", device_id, e);
                                event_emitter.emit_device_error(
                                    device_id.clone(),
                                    device.name().to_string(),
                                    e.to_string(),
                                );
                            }
                        }
                    }
                }
            }
        });

        tracing::info!("Health check loop started");
    }

    /// Create a device, register it, then try to connect.
    ///
    /// The device stays registered even when the first connect fails (the
    /// printer is off, the cable is out): prints connect on demand, so it
    /// starts working as soon as the device is back, without a restart.
    /// Types the desktop app does not drive as a device (Çağrı-ID boxes are
    /// read by the caller-ID listener instead) are skipped quietly.
    pub async fn register_device(&self, device_config: &DeviceConfig) -> HardwareResult<()> {
        if let DeviceType::Other(kind) = &device_config.device_type {
            tracing::info!(
                "Skipping {} ({}): not a driven device",
                device_config.id,
                kind
            );
            return Ok(());
        }
        if self.registry.has_device(&device_config.id).await {
            let _ = self.registry.unregister(&device_config.id).await;
        }
        let mut device = match self.factory.create(device_config) {
            Ok(d) => d,
            Err(e) => {
                self.event_emitter.emit_device_error(
                    device_config.id.clone(),
                    device_config.name.clone(),
                    e.to_string(),
                );
                return Err(e);
            }
        };
        if device_config.auto_connect {
            match device.connect().await {
                Ok(()) => self
                    .event_emitter
                    .emit_device_connected(device_config.id.clone(), device_config.name.clone()),
                Err(e) => {
                    tracing::warn!("Device {} not reachable yet: {}", device_config.id, e);
                    self.event_emitter.emit_device_error(
                        device_config.id.clone(),
                        device_config.name.clone(),
                        e.to_string(),
                    );
                }
            }
        }
        self.registry.register(device).await
    }

    /// Disconnect and forget a device.
    pub async fn remove_device(&self, device_id: &str) -> HardwareResult<()> {
        if let Ok(device_arc) = self.registry.get_device(device_id).await {
            let _ = device_arc.write().await.disconnect().await;
        }
        self.registry.unregister(device_id).await
    }

    /// Disconnect a device but keep it registered.
    pub async fn disconnect_device(&self, device_id: &str) -> HardwareResult<()> {
        let device_arc = self.registry.get_device(device_id).await?;
        let mut device = device_arc.write().await;
        device.disconnect().await?;
        self.event_emitter.emit_device_disconnected(
            device_id.to_string(),
            device.name().to_string(),
            None,
        );
        Ok(())
    }

    /// Exercise a device the way a user would recognise: a printer prints a
    /// short page with every Turkish letter, anything else reconnects.
    pub async fn test_device(&self, device_id: &str) -> HardwareResult<String> {
        let device_arc = self.registry.get_device(device_id).await?;
        let mut device = device_arc.write().await;
        if let Some(printer) = device.as_printer_mut() {
            printer
                .print_text(
                    "HummyTummy test fişi\nÇç Ğğ İı Öö Şş Üü\nYazıcı bağlantısı çalışıyor.\n",
                    TextAlignment::Center,
                    TextStyle::default(),
                )
                .await?;
            printer.feed_paper(3).await?;
            printer.cut_paper(true).await?;
            printer.flush().await?;
            return Ok("Test sayfası yazdırıldı".to_string());
        }
        let _ = device.disconnect().await;
        device.connect().await?;
        Ok("Cihaz bağlandı".to_string())
    }

    /// Get all device statuses
    pub async fn get_all_device_statuses(&self) -> Vec<DeviceStatus> {
        self.registry.get_all_statuses().await
    }

    /// Get status of a specific device
    pub async fn get_device_status(&self, device_id: &str) -> HardwareResult<DeviceStatus> {
        self.registry.get_device_status(device_id).await
    }

    /// Check if device exists
    pub async fn has_device(&self, device_id: &str) -> bool {
        self.registry.has_device(device_id).await
    }

    /// Print receipt on a specific printer
    pub async fn print_receipt(
        &self,
        device_id: &str,
        receipt: &ReceiptData,
    ) -> HardwareResult<()> {
        let device_arc = self.registry.get_device(device_id).await?;
        let mut device = device_arc.write().await;

        // Downcast to PrinterDevice
        let printer = device.as_printer_mut().ok_or_else(|| {
            HardwareError::UnsupportedOperation(format!("Device {} is not a printer", device_id))
        })?;

        printer.print_receipt(receipt).await?;
        printer.flush().await?;

        self.event_emitter
            .emit_print_completed(device_id.to_string(), Some(receipt.order.id.clone()));

        Ok(())
    }

    /// Print kitchen order on a specific printer
    pub async fn print_kitchen_order(
        &self,
        device_id: &str,
        order: &KitchenOrderData,
    ) -> HardwareResult<()> {
        let device_arc = self.registry.get_device(device_id).await?;
        let mut device = device_arc.write().await;

        // Downcast to PrinterDevice
        let printer = device.as_printer_mut().ok_or_else(|| {
            HardwareError::UnsupportedOperation(format!("Device {} is not a printer", device_id))
        })?;

        printer.print_kitchen_order(order).await?;
        printer.flush().await?;

        self.event_emitter
            .emit_print_completed(device_id.to_string(), Some(order.order.id.clone()));

        Ok(())
    }

    /// Pop the cash drawer wired to a printer (ESC/POS drawer-kick pulse).
    ///
    /// Resolves the device, downcasts to `PrinterDevice`, and dispatches the
    /// drawer-kick command — mirroring `print_receipt`'s dispatch. Surfaces a
    /// `CashDrawerOpened` event on success so the UI can confirm the pop.
    pub async fn open_cash_drawer(&self, device_id: &str) -> HardwareResult<()> {
        let device_arc = self.registry.get_device(device_id).await?;
        let mut device = device_arc.write().await;

        // Downcast to PrinterDevice — the drawer kicks off the printer's
        // RJ-11/RJ-12 port via the ESC/POS pulse command.
        let printer = device.as_printer_mut().ok_or_else(|| {
            HardwareError::UnsupportedOperation(format!("Device {} is not a printer", device_id))
        })?;

        printer.open_cash_drawer().await?;
        printer.flush().await?;

        self.event_emitter.emit_drawer_opened(device_id.to_string());

        Ok(())
    }

    /// Execute a generic operation on a device
    pub async fn execute_device_operation<F, R>(
        &self,
        device_id: &str,
        operation: F,
    ) -> HardwareResult<R>
    where
        F: FnOnce(
            &mut Box<dyn HardwareDevice>,
        )
            -> std::pin::Pin<Box<dyn std::future::Future<Output = HardwareResult<R>> + '_>>,
    {
        self.registry.with_device(device_id, operation).await
    }

    /// Disconnect all devices and cleanup
    pub async fn shutdown(&self) -> HardwareResult<()> {
        tracing::info!("Shutting down hardware manager...");
        // Signal the spawned health-check loop to exit on its next tick. It
        // holds a clone of this settings Arc and breaks when
        // enable_health_checks is false; without this a re-init (which replaces
        // the manager) would leak a forever-running background task per call.
        self.global_settings.write().await.enable_health_checks = false;
        self.registry.clear().await?;
        tracing::info!("Hardware manager shutdown complete");
        Ok(())
    }

    /// Reconnect a specific device
    pub async fn reconnect_device(&self, device_id: &str) -> HardwareResult<()> {
        let device_arc = self.registry.get_device(device_id).await?;
        let mut device = device_arc.write().await;

        tracing::info!("Reconnecting device {}...", device_id);

        // Disconnect first
        if let Err(e) = device.disconnect().await {
            tracing::warn!("Error during disconnect: {}", e);
        }

        // Reconnect
        device.connect().await?;

        self.event_emitter
            .emit_device_connected(device_id.to_string(), device.name().to_string());

        Ok(())
    }

    /// Get event emitter for direct use
    pub fn event_emitter(&self) -> &HardwareEventEmitter {
        &self.event_emitter
    }

    /// Get device count
    pub async fn device_count(&self) -> usize {
        self.registry.device_count().await
    }
}

// Printer dispatch now goes through HardwareDevice::as_printer_mut (a safe
// trait hook overridden by EscPosPrinter) — the previous unsafe transmute to
// dyn Any relied on the wrong vtable and always failed the downcast.
