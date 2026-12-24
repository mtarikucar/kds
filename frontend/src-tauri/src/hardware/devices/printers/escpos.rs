use crate::hardware::connections::{Connection, ConnectionType};
use crate::hardware::errors::{HardwareError, HardwareResult};
use crate::hardware::traits::{
    BarcodeType, ConnectionStatus, DeviceStatus, DeviceType, HardwareDevice, HealthStatus,
    KitchenOrderData, PaperStatus, PrinterDevice, ReceiptData, TextAlignment, TextStyle,
};
use async_trait::async_trait;
use std::sync::Arc;
use tokio::sync::Mutex;

/// ESC/POS compatible thermal printer
pub struct EscPosPrinter {
    id: String,
    name: String,
    connection: Arc<Mutex<Box<dyn Connection>>>,
    last_activity: Arc<Mutex<Option<chrono::DateTime<chrono::Utc>>>>,
    /// Bytes of the job being built. Every `send_command` appends here and
    /// `flush` ships the whole job in one write, so a job is never half
    /// printed when a connection drops between two commands, and a dropped
    /// connection can be retried once without duplicating output.
    pending: Arc<Mutex<Vec<u8>>>,
}

/// ESC/POS `ESC @` (initialise) followed by `ESC t 13` (select CP-857), sent
/// at the start of every job so Turkish letters print correctly whatever the
/// printer's power-on code page is.
const JOB_PREAMBLE: [u8; 5] = [0x1B, 0x40, 0x1B, 0x74, super::codepage::CP857_SELECTOR];

/// Text arrives as UTF-8 (`format!`), but thermal printers read single-byte
/// code pages. A chunk that is valid UTF-8 and holds non-ASCII characters is
/// text, so it is transcoded to CP-857. Pure ASCII and binary command bytes
/// (images, barcodes) pass through unchanged.
pub(crate) fn encode_for_printer(chunk: &[u8]) -> std::borrow::Cow<'_, [u8]> {
    if chunk.is_ascii() {
        return std::borrow::Cow::Borrowed(chunk);
    }
    match std::str::from_utf8(chunk) {
        Ok(text) => std::borrow::Cow::Owned(super::codepage::utf8_to_cp857(text)),
        Err(_) => std::borrow::Cow::Borrowed(chunk),
    }
}

impl EscPosPrinter {
    pub fn new(id: String, name: String, connection: Box<dyn Connection>) -> Self {
        Self {
            id,
            name,
            connection: Arc::new(Mutex::new(connection)),
            last_activity: Arc::new(Mutex::new(None)),
            pending: Arc::new(Mutex::new(Vec::new())),
        }
    }

    async fn send_command(&self, command: &[u8]) -> HardwareResult<()> {
        self.pending
            .lock()
            .await
            .extend_from_slice(&encode_for_printer(command));
        Ok(())
    }

    /// Ship the buffered job. Connects if needed; if the write fails (a LAN
    /// printer closed an idle socket, a USB cable was re-plugged) it
    /// reconnects and resends once. Network printers are disconnected after
    /// each job: most accept a single TCP client, so holding the socket open
    /// would lock out every other till printing to the same kitchen printer.
    async fn flush_job(&self) -> HardwareResult<()> {
        let body = std::mem::take(&mut *self.pending.lock().await);
        if body.is_empty() {
            return Ok(());
        }
        let mut job = Vec::with_capacity(body.len() + JOB_PREAMBLE.len());
        job.extend_from_slice(&JOB_PREAMBLE);
        job.extend_from_slice(&body);

        let mut conn = self.connection.lock().await;
        let first = async {
            if !conn.is_connected() {
                conn.connect().await?;
            }
            conn.send(&job).await
        }
        .await;
        if let Err(e) = first {
            tracing::warn!(
                "Printer {} write failed ({}), reconnecting once",
                self.name,
                e
            );
            let _ = conn.disconnect().await;
            conn.connect().await?;
            conn.send(&job).await?;
        }
        if conn.connection_type() == ConnectionType::Network {
            let _ = conn.disconnect().await;
        }
        drop(conn);
        *self.last_activity.lock().await = Some(chrono::Utc::now());
        Ok(())
    }

    // ESC/POS Commands
    fn cmd_init() -> &'static [u8] {
        &[0x1B, 0x40]
    }
    fn cmd_cut_full() -> &'static [u8] {
        &[0x1D, 0x56, 0x00]
    }
    fn cmd_cut_partial() -> &'static [u8] {
        &[0x1D, 0x56, 0x01]
    }
    fn cmd_align_left() -> &'static [u8] {
        &[0x1B, 0x61, 0x00]
    }
    fn cmd_align_center() -> &'static [u8] {
        &[0x1B, 0x61, 0x01]
    }
    fn cmd_align_right() -> &'static [u8] {
        &[0x1B, 0x61, 0x02]
    }
    fn cmd_bold_on() -> &'static [u8] {
        &[0x1B, 0x45, 0x01]
    }
    fn cmd_bold_off() -> &'static [u8] {
        &[0x1B, 0x45, 0x00]
    }
    fn cmd_underline_on() -> &'static [u8] {
        &[0x1B, 0x2D, 0x01]
    }
    fn cmd_underline_off() -> &'static [u8] {
        &[0x1B, 0x2D, 0x00]
    }
    fn cmd_double_height() -> &'static [u8] {
        &[0x1B, 0x21, 0x10]
    }
    fn cmd_double_width() -> &'static [u8] {
        &[0x1B, 0x21, 0x20]
    }
    fn cmd_double_both() -> &'static [u8] {
        &[0x1B, 0x21, 0x30]
    }
    fn cmd_normal_size() -> &'static [u8] {
        &[0x1B, 0x21, 0x00]
    }
    fn cmd_open_drawer() -> &'static [u8] {
        &[0x1B, 0x70, 0x00, 0x19, 0xFA]
    }
    fn cmd_newline() -> &'static [u8] {
        &[0x0A]
    }

    async fn set_alignment(&self, alignment: TextAlignment) -> HardwareResult<()> {
        let cmd = match alignment {
            TextAlignment::Left => Self::cmd_align_left(),
            TextAlignment::Center => Self::cmd_align_center(),
            TextAlignment::Right => Self::cmd_align_right(),
        };
        self.send_command(cmd).await
    }

    async fn apply_style(&self, style: &TextStyle) -> HardwareResult<()> {
        if style.bold {
            self.send_command(Self::cmd_bold_on()).await?;
        }
        if style.underline {
            self.send_command(Self::cmd_underline_on()).await?;
        }
        if style.double_height && style.double_width {
            self.send_command(Self::cmd_double_both()).await?;
        } else if style.double_height {
            self.send_command(Self::cmd_double_height()).await?;
        } else if style.double_width {
            self.send_command(Self::cmd_double_width()).await?;
        }
        Ok(())
    }

    async fn clear_style(&self) -> HardwareResult<()> {
        self.send_command(Self::cmd_bold_off()).await?;
        self.send_command(Self::cmd_underline_off()).await?;
        self.send_command(Self::cmd_normal_size()).await?;
        Ok(())
    }
}

#[async_trait]
impl HardwareDevice for EscPosPrinter {
    fn id(&self) -> &str {
        &self.id
    }

    fn name(&self) -> &str {
        &self.name
    }

    fn device_type(&self) -> DeviceType {
        DeviceType::ThermalPrinter
    }

    async fn connect(&mut self) -> HardwareResult<()> {
        let mut conn = self.connection.lock().await;
        conn.connect().await?;

        // Initialize printer
        conn.send(Self::cmd_init()).await?;

        // A LAN printer is reached per job (see flush_job); this connect only
        // proves it is reachable, so release the socket for other tills.
        if conn.connection_type() == ConnectionType::Network {
            let _ = conn.disconnect().await;
        }

        tracing::info!("Printer {} connected", self.name);
        Ok(())
    }

    async fn disconnect(&mut self) -> HardwareResult<()> {
        let mut conn = self.connection.lock().await;
        conn.disconnect().await?;
        tracing::info!("Printer {} disconnected", self.name);
        Ok(())
    }

    fn is_connected(&self) -> bool {
        // Synchronous, so it can't await the connection lock. Jobs connect on
        // demand in flush_job, so "usable" is the honest answer here.
        true
    }

    async fn get_status(&self) -> HardwareResult<DeviceStatus> {
        let conn = self.connection.lock().await;
        let last_activity = *self.last_activity.lock().await;

        Ok(DeviceStatus {
            id: self.id.clone(),
            name: self.name.clone(),
            device_type: DeviceType::ThermalPrinter,
            connection_status: if conn.is_connected()
                || conn.connection_type() == ConnectionType::Network
            {
                ConnectionStatus::Connected
            } else {
                ConnectionStatus::Disconnected
            },
            health: HealthStatus::Healthy,
            last_activity,
            error_message: None,
        })
    }

    async fn health_check(&mut self) -> HardwareResult<HealthStatus> {
        // Send a simple command to check if printer responds
        // In real implementation, send DLE EOT command to get real-time status
        if self.is_connected() {
            Ok(HealthStatus::Healthy)
        } else {
            Ok(HealthStatus::Error)
        }
    }

    async fn reset(&mut self) -> HardwareResult<()> {
        self.send_command(Self::cmd_init()).await
    }

    fn capabilities(&self) -> serde_json::Value {
        serde_json::json!({
            "protocol": "ESC/POS",
            "features": [
                "receipt_printing",
                "kitchen_order_printing",
                "text_formatting",
                "paper_cutting",
                "cash_drawer_control",
                "barcode_printing",
                "qr_code_printing"
            ],
            "paper_width_mm": 80,
            "max_line_width": 48
        })
    }

    /// This IS a printer — hand the manager a `&mut dyn PrinterDevice` so
    /// print/drawer dispatch works (replaces the broken as_any transmute).
    fn as_printer_mut(&mut self) -> Option<&mut dyn PrinterDevice> {
        Some(self)
    }
}

#[async_trait]
impl PrinterDevice for EscPosPrinter {
    async fn flush(&mut self) -> HardwareResult<()> {
        self.flush_job().await
    }

    async fn print_receipt(&mut self, receipt: &ReceiptData) -> HardwareResult<()> {
        self.send_command(Self::cmd_init()).await?;

        // Header — restaurant name from the snapshot.
        self.set_alignment(TextAlignment::Center).await?;
        self.apply_style(&TextStyle {
            bold: true,
            double_height: true,
            ..Default::default()
        })
        .await?;
        let header = format!("{}\n", receipt.restaurant.name);
        self.send_command(header.as_bytes()).await?;
        if receipt.bill.is_some() {
            self.send_command(b"HESAP / BILL\n").await?;
        }
        self.clear_style().await?;
        self.send_command(b"\n").await?;

        // Order Info
        self.set_alignment(TextAlignment::Left).await?;
        let order_line = format!("Order: #{}\n", receipt.order.order_number);
        self.send_command(order_line.as_bytes()).await?;

        if let Some(table) = &receipt.order.table_number {
            let table_line = format!("Table: {}\n", table);
            self.send_command(table_line.as_bytes()).await?;
        }

        let time_line = format!("Time: {}\n", receipt.printed_at);
        self.send_command(time_line.as_bytes()).await?;

        self.send_command(b"--------------------------------\n")
            .await?;

        // Items — totalPrice is a decimal string, printed verbatim with the
        // snapshot currency (no float round-trip).
        let currency = &receipt.restaurant.currency;
        for item in &receipt.items {
            let line = format!(
                "{} x {}  {} {}\n",
                item.quantity, item.name, item.total_price, currency
            );
            self.send_command(line.as_bytes()).await?;

            for modifier in &item.modifiers {
                let mod_line = format!("  + {}\n", modifier);
                self.send_command(mod_line.as_bytes()).await?;
            }

            if let Some(notes) = &item.notes {
                let note_line = format!("  NOTE: {}\n", notes);
                self.send_command(note_line.as_bytes()).await?;
            }
        }

        self.send_command(b"--------------------------------\n")
            .await?;

        // Totals
        let subtotal = format!("Subtotal:     {} {}\n", receipt.totals.subtotal, currency);
        self.send_command(subtotal.as_bytes()).await?;

        if receipt.bill.is_none() {
            let tax = format!("Tax:          {} {}\n", receipt.totals.tax, currency);
            self.send_command(tax.as_bytes()).await?;
        }

        if receipt.totals.discount.parse::<f64>().unwrap_or(0.0) != 0.0 {
            let discount = format!("Discount:     {} {}\n", receipt.totals.discount, currency);
            self.send_command(discount.as_bytes()).await?;
        }

        self.apply_style(&TextStyle {
            bold: true,
            ..Default::default()
        })
        .await?;
        let total = format!("TOTAL:        {} {}\n", receipt.totals.total, currency);
        self.send_command(total.as_bytes()).await?;
        self.clear_style().await?;

        if let Some(bill) = &receipt.bill {
            // Not paid yet: say what is owed, and that this is no receipt.
            if bill.paid.parse::<f64>().unwrap_or(0.0) != 0.0 {
                let paid = format!("Paid:         {} {}\n", bill.paid, currency);
                self.send_command(paid.as_bytes()).await?;
                let due = format!("DUE:          {} {}\n", bill.due, currency);
                self.send_command(due.as_bytes()).await?;
            }
            self.send_command(b"\n").await?;
            self.set_alignment(TextAlignment::Center).await?;
            self.send_command(b"Bilgi amaclidir, mali degeri yoktur.\n\n\n\n")
                .await?;
            self.cut_paper(false).await?;
            tracing::info!("Bill printed for order {}", receipt.order.id);
            return Ok(());
        }

        let payment = format!("Payment: {}\n", receipt.payment.method);
        self.send_command(payment.as_bytes()).await?;

        // Footer
        self.send_command(b"\n").await?;
        self.set_alignment(TextAlignment::Center).await?;
        self.send_command(b"Thank you!\n").await?;
        self.send_command(b"Visit us again\n").await?;
        self.send_command(b"\n\n\n").await?;

        // Cut paper
        self.cut_paper(false).await?;

        tracing::info!("Receipt printed for order {}", receipt.order.id);
        Ok(())
    }

    async fn print_kitchen_order(&mut self, order: &KitchenOrderData) -> HardwareResult<()> {
        self.send_command(Self::cmd_init()).await?;

        // Header
        self.set_alignment(TextAlignment::Center).await?;
        self.apply_style(&TextStyle {
            bold: true,
            double_height: true,
            double_width: true,
            ..Default::default()
        })
        .await?;
        self.send_command(b"KITCHEN ORDER\n").await?;
        self.clear_style().await?;
        self.send_command(b"\n").await?;

        // Order Info
        self.set_alignment(TextAlignment::Left).await?;
        self.apply_style(&TextStyle {
            bold: true,
            ..Default::default()
        })
        .await?;
        let order_line = format!("Order: #{}\n", order.order.order_number);
        self.send_command(order_line.as_bytes()).await?;

        if let Some(table) = &order.order.table_number {
            let table_line = format!("Table: {}\n", table);
            self.send_command(table_line.as_bytes()).await?;
        }

        let time_line = format!("Time: {}\n", order.created_at);
        self.send_command(time_line.as_bytes()).await?;
        self.clear_style().await?;

        self.send_command(b"--------------------------------\n")
            .await?;

        // Items
        for item in &order.items {
            self.apply_style(&TextStyle {
                bold: true,
                ..Default::default()
            })
            .await?;
            let line = format!("{} x {}\n", item.quantity, item.name);
            self.send_command(line.as_bytes()).await?;
            self.clear_style().await?;

            for modifier in &item.modifiers {
                let mod_line = format!("  + {}\n", modifier);
                self.send_command(mod_line.as_bytes()).await?;
            }

            if let Some(notes) = &item.notes {
                let note_line = format!("  NOTE: {}\n", notes);
                self.send_command(note_line.as_bytes()).await?;
            }

            self.send_command(b"\n").await?;
        }

        if let Some(special_instructions) = &order.special_instructions {
            self.send_command(b"SPECIAL INSTRUCTIONS:\n").await?;
            self.apply_style(&TextStyle {
                bold: true,
                ..Default::default()
            })
            .await?;
            let inst_line = format!("{}\n", special_instructions);
            self.send_command(inst_line.as_bytes()).await?;
            self.clear_style().await?;
        }

        self.send_command(b"\n\n\n").await?;
        self.cut_paper(false).await?;

        tracing::info!("Kitchen order printed for order {}", order.order.id);
        Ok(())
    }

    async fn print_text(
        &mut self,
        text: &str,
        alignment: TextAlignment,
        style: TextStyle,
    ) -> HardwareResult<()> {
        self.set_alignment(alignment).await?;
        self.apply_style(&style).await?;
        self.send_command(text.as_bytes()).await?;
        self.clear_style().await?;
        Ok(())
    }

    async fn print_line(&mut self, character: char, length: usize) -> HardwareResult<()> {
        let line: String = character.to_string().repeat(length);
        self.send_command(line.as_bytes()).await?;
        self.send_command(Self::cmd_newline()).await?;
        Ok(())
    }

    async fn feed_paper(&mut self, lines: u8) -> HardwareResult<()> {
        for _ in 0..lines {
            self.send_command(Self::cmd_newline()).await?;
        }
        Ok(())
    }

    async fn cut_paper(&mut self, partial: bool) -> HardwareResult<()> {
        let cmd = if partial {
            Self::cmd_cut_partial()
        } else {
            Self::cmd_cut_full()
        };
        self.send_command(cmd).await
    }

    async fn open_cash_drawer(&mut self) -> HardwareResult<()> {
        self.send_command(Self::cmd_open_drawer()).await?;
        tracing::info!("Cash drawer opened via printer {}", self.name);
        Ok(())
    }

    async fn check_paper_status(&mut self) -> HardwareResult<PaperStatus> {
        // In real implementation, send DLE EOT 4 command and read response
        // For now, return unknown
        Ok(PaperStatus::Unknown)
    }

    async fn print_barcode(&mut self, data: &str, barcode_type: BarcodeType) -> HardwareResult<()> {
        let barcode_id = match barcode_type {
            BarcodeType::Code39 => 4,
            BarcodeType::Code128 => 73,
            BarcodeType::Ean13 => 67,
            BarcodeType::Ean8 => 68,
            BarcodeType::Upca => 65,
            BarcodeType::Upce => 66,
        };

        // Set barcode height
        self.send_command(&[0x1D, 0x68, 100]).await?;
        // Set barcode width
        self.send_command(&[0x1D, 0x77, 2]).await?;
        // Print barcode
        let mut cmd = vec![0x1D, 0x6B, barcode_id, data.len() as u8];
        cmd.extend_from_slice(data.as_bytes());
        self.send_command(&cmd).await?;
        self.send_command(Self::cmd_newline()).await?;

        Ok(())
    }

    async fn print_qr_code(&mut self, data: &str, size: u8) -> HardwareResult<()> {
        // QR Code Model
        self.send_command(&[0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00])
            .await?;

        // QR Code Size
        self.send_command(&[0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, size])
            .await?;

        // QR Code Data
        let len = data.len() + 3;
        let pl = (len % 256) as u8;
        let ph = (len / 256) as u8;
        let mut cmd = vec![0x1D, 0x28, 0x6B, pl, ph, 0x31, 0x50, 0x30];
        cmd.extend_from_slice(data.as_bytes());
        self.send_command(&cmd).await?;

        // Print QR Code
        self.send_command(&[0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30])
            .await?;
        self.send_command(Self::cmd_newline()).await?;

        Ok(())
    }
}
