package com.hummytummy.pos

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.content.Context
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors

/**
 * `window.HummyAndroid` in the web app.
 *
 * Prints raw ESC/POS bytes to the till's built-in printer. Sunmi devices
 * (and other tills that follow the same convention) expose it as a
 * pre-paired virtual Bluetooth device "InnerPrinter" at 00:11:22:33:44:55
 * speaking ESC/POS over the serial-port profile. On any other Android
 * device the user can pick a paired Bluetooth receipt printer instead.
 *
 * Calls are only honoured while the page shown is on the HummyTummy host,
 * so a link that leaves the site can't drive the printer.
 */
class PrinterBridge(
    private val context: Context,
    private val webView: WebView,
    private val currentHost: () -> String?,
) {
    private val io = Executors.newSingleThreadExecutor()
    private val prefs = context.getSharedPreferences("printer", Context.MODE_PRIVATE)

    private fun allowed(): Boolean {
        val host = currentHost() ?: return false
        return host == BuildConfig.APP_HOST || host.endsWith("." + BuildConfig.APP_HOST)
    }

    @JavascriptInterface
    fun printEscPos(base64: String, callbackId: String) {
        if (!allowed()) {
            reply(callbackId, false, "Bu sayfadan yazdırılamaz")
            return
        }
        val bytes = try {
            Base64.decode(base64, Base64.DEFAULT)
        } catch (e: IllegalArgumentException) {
            reply(callbackId, false, "Geçersiz yazdırma verisi")
            return
        }
        io.execute {
            val result = runCatching { send(bytes) }
            reply(callbackId, result.isSuccess, result.exceptionOrNull()?.message ?: "")
        }
    }

    /** Name of the printer prints go to, or "" if none is available. */
    @JavascriptInterface
    fun printerName(): String = runCatching { target()?.let { safeName(it) } }.getOrNull() ?: ""

    /** Paired Bluetooth devices as JSON `[{"name","address"}]`. */
    @JavascriptInterface
    @SuppressLint("MissingPermission")
    fun listPrinters(): String {
        val out = JSONArray()
        runCatching {
            adapter()?.bondedDevices?.forEach {
                out.put(JSONObject().put("name", safeName(it)).put("address", it.address))
            }
        }
        return out.toString()
    }

    /** Use this paired Bluetooth printer when there is no built-in one. */
    @JavascriptInterface
    fun setPrinter(address: String) {
        if (!allowed()) return
        prefs.edit().putString("address", address).apply()
    }

    @Suppress("DEPRECATION")
    private fun adapter(): BluetoothAdapter? = BluetoothAdapter.getDefaultAdapter()

    @SuppressLint("MissingPermission")
    private fun safeName(d: BluetoothDevice): String = runCatching { d.name }.getOrNull() ?: d.address

    @SuppressLint("MissingPermission")
    private fun target(): BluetoothDevice? {
        val bonded = adapter()?.bondedDevices ?: return null
        bonded.firstOrNull { it.address == INNER_PRINTER_ADDRESS }?.let { return it }
        bonded.firstOrNull { safeName(it).equals("InnerPrinter", ignoreCase = true) }?.let { return it }
        val saved = prefs.getString("address", null) ?: return null
        return bonded.firstOrNull { it.address == saved }
    }

    @SuppressLint("MissingPermission")
    private fun send(bytes: ByteArray) {
        val bt = adapter() ?: error("Bu cihazda Bluetooth yok")
        if (!bt.isEnabled) error("Bluetooth kapalı, yazıcı için açın")
        val device = target() ?: error("Yazıcı bulunamadı. Dahili yazıcı yoksa ayarlardan bir Bluetooth yazıcı seçin.")
        // Retry once: the virtual printer occasionally refuses the first
        // connection right after boot.
        var last: Exception? = null
        repeat(2) {
            try {
                device.createRfcommSocketToServiceRecord(SPP).use { socket ->
                    bt.cancelDiscovery()
                    socket.connect()
                    socket.outputStream.write(bytes)
                    socket.outputStream.flush()
                    // Let the printer drain its buffer before the link drops.
                    Thread.sleep(400)
                }
                return
            } catch (e: Exception) {
                last = e
                Thread.sleep(300)
            }
        }
        throw IllegalStateException("Yazıcıya bağlanılamadı: ${last?.message ?: ""}")
    }

    private fun reply(id: String, ok: Boolean, message: String) {
        val js = "window.__hummyPrintResult && window.__hummyPrintResult(" +
            JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(message) + ")"
        webView.post { webView.evaluateJavascript(js, null) }
    }

    companion object {
        const val INNER_PRINTER_ADDRESS = "00:11:22:33:44:55"
        val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    }
}
