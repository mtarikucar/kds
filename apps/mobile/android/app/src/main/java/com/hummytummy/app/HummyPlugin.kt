package com.hummytummy.app

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.WindowManager
import androidx.core.content.edit
import androidx.core.view.WindowCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.net.InetSocketAddress
import java.net.Socket
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.util.UUID
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * What the panel needs from the phone and no ready-made plugin gives.
 * The other half: frontend/src/lib/native/plugins.ts
 */
@CapacitorPlugin(
    name = "Hummy",
    permissions = [
        Permission(alias = HummyPlugin.BLUETOOTH, strings = [Manifest.permission.BLUETOOTH_CONNECT]),
        Permission(alias = HummyPlugin.LOCAL_NETWORK, strings = ["android.permission.ACCESS_LOCAL_NETWORK"]),
    ],
)
class HummyPlugin : Plugin() {
    private val printing = Executors.newSingleThreadExecutor()
    private val prefs by lazy { context.getSharedPreferences("session", Context.MODE_PRIVATE) }

    // --- A place for the session: encrypted, the key never leaves the phone's Keystore ---

    private fun secretKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY_NAME, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(
                    KEY_NAME,
                    KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
                )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build(),
            )
            generateKey()
        }
    }

    @PluginMethod
    fun secureGet(call: PluginCall) {
        val key = call.getString("key") ?: return call.reject("key missing")
        val value = prefs.getString(key, null)?.let { stored ->
            try {
                val (iv, text) = stored.split(":").map { Base64.decode(it, Base64.NO_WRAP) }
                Cipher.getInstance(CIPHER).run {
                    init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, iv))
                    String(doFinal(text))
                }
            } catch (_: GeneralSecurityException) {
                // The key is gone (a restored phone). What it locked is lost: sign in again.
                prefs.edit { remove(key) }
                null
            }
        }
        call.resolve(JSObject().put("value", value ?: JSObject.NULL))
    }

    @PluginMethod
    fun secureSet(call: PluginCall) {
        val key = call.getString("key") ?: return call.reject("key missing")
        val value = call.getString("value") ?: return call.reject("value missing")
        try {
            val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, secretKey()) }
            val text = cipher.doFinal(value.toByteArray())
            val stored = listOf(cipher.iv, text).joinToString(":") { Base64.encodeToString(it, Base64.NO_WRAP) }
            prefs.edit(commit = true) { putString(key, stored) }
            call.resolve()
        } catch (e: GeneralSecurityException) {
            call.reject("keystore", e)
        }
    }

    @PluginMethod
    fun secureRemove(call: PluginCall) {
        val key = call.getString("key") ?: return call.reject("key missing")
        prefs.edit(commit = true) { remove(key) }
        call.resolve()
    }

    // --- Screen ---

    @PluginMethod
    fun setBars(call: PluginCall) {
        val top: Int
        val bottom: Int
        try {
            top = Color.parseColor(call.getString("top"))
            bottom = Color.parseColor(call.getString("bottom"))
        } catch (_: RuntimeException) {
            return call.reject("not a colour")
        }
        activity.runOnUiThread {
            val window = activity.window
            // The web view is laid out between the bars, so behind them shows the window itself.
            window.decorView.run {
                // A new background takes the room kept free for the bars away again.
                val (left, above, right, below) = listOf(paddingLeft, paddingTop, paddingRight, paddingBottom)
                background = TwoColours(top, bottom)
                setPadding(left, above, right, below)
                requestApplyInsets()
            }
            if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
            WindowCompat.getInsetsController(window, window.decorView).run {
                isAppearanceLightStatusBars = call.getBoolean("darkTop") != true
                isAppearanceLightNavigationBars = call.getBoolean("darkBottom") != true
            }
            call.resolve()
        }
    }

    private class TwoColours(private val top: Int, private val bottom: Int) : Drawable() {
        private val paint = Paint()

        override fun draw(canvas: Canvas) {
            val middle = bounds.exactCenterY()
            paint.color = top
            canvas.drawRect(0f, 0f, bounds.right.toFloat(), middle, paint)
            paint.color = bottom
            canvas.drawRect(0f, middle, bounds.right.toFloat(), bounds.bottom.toFloat(), paint)
        }

        override fun setAlpha(alpha: Int) = Unit

        override fun setColorFilter(colorFilter: ColorFilter?) = Unit

        @Deprecated("Deprecated in Java")
        override fun getOpacity() = PixelFormat.OPAQUE
    }

    @PluginMethod
    fun keepAwake(call: PluginCall) {
        activity.runOnUiThread {
            val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            if (call.getBoolean("on") == true) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
            call.resolve()
        }
    }

    // --- Receipt printer ---

    private fun allowed(alias: String): Boolean = when (alias) {
        BLUETOOTH -> Build.VERSION.SDK_INT < 31 || getPermissionState(alias) == PermissionState.GRANTED
        else -> Build.VERSION.SDK_INT < 37 || getPermissionState(alias) == PermissionState.GRANTED
    }

    private fun bluetooth(): BluetoothAdapter? =
        context.getSystemService(BluetoothManager::class.java)?.adapter?.takeIf { it.isEnabled }

    @PluginMethod
    fun listPrinters(call: PluginCall) {
        if (!allowed(BLUETOOTH)) return requestPermissionForAlias(BLUETOOTH, call, "bluetoothAnswered")
        list(call)
    }

    @PermissionCallback
    private fun bluetoothAnswered(call: PluginCall) {
        if (allowed(BLUETOOTH)) list(call) else call.reject("bluetooth not allowed")
    }

    @SuppressLint("MissingPermission")
    private fun list(call: PluginCall) {
        val adapter = bluetooth() ?: return call.reject("bluetooth is off")
        val printers = adapter.bondedDevices
            .sortedByDescending { it.isBuiltIn() }
            .map {
                JSObject().put("name", it.name ?: it.address).put("address", it.address).put("builtIn", it.isBuiltIn())
            }
        call.resolve(JSObject().put("printers", JSArray(printers)))
    }

    /** Sunmi tills, and others after them, show their own printer as this paired device. */
    @SuppressLint("MissingPermission")
    private fun BluetoothDevice.isBuiltIn() =
        address == "00:11:22:33:44:55" || name.equals("InnerPrinter", ignoreCase = true)

    @PluginMethod
    fun print(call: PluginCall) {
        val alias = if (call.getString("host") != null) LOCAL_NETWORK else BLUETOOTH
        if (!allowed(alias)) return requestPermissionForAlias(alias, call, "printAnswered")
        send(call)
    }

    @PermissionCallback
    private fun printAnswered(call: PluginCall) {
        val alias = if (call.getString("host") != null) LOCAL_NETWORK else BLUETOOTH
        if (allowed(alias)) send(call) else call.reject("not allowed")
    }

    private fun send(call: PluginCall) {
        val bytes = try {
            Base64.decode(call.getString("data").orEmpty(), Base64.DEFAULT)
        } catch (e: IllegalArgumentException) {
            return call.reject("not base64", e)
        }
        val host = call.getString("host")
        // One at a time: two receipts at once would print through each other.
        printing.execute {
            try {
                if (host != null) {
                    toNetwork(host, call.getInt("port") ?: 9100, bytes)
                } else {
                    toBluetooth(call.getString("address").orEmpty(), bytes)
                }
                call.resolve()
            } catch (e: Exception) {
                call.reject(e.message ?: "printer did not answer", e)
            }
        }
    }

    private fun toNetwork(host: String, port: Int, bytes: ByteArray) = Socket().use { socket ->
        socket.connect(InetSocketAddress(host, port), 8000)
        socket.getOutputStream().run {
            write(bytes)
            flush()
        }
        // Hanging up at once makes some printers drop the end of the receipt.
        socket.shutdownOutput()
        Thread.sleep(400)
    }

    @SuppressLint("MissingPermission")
    private fun toBluetooth(address: String, bytes: ByteArray) {
        val device = bluetooth()?.bondedDevices?.firstOrNull { it.address == address }
            ?: throw IllegalStateException("printer not paired, or bluetooth is off")
        fun once() = device.createRfcommSocketToServiceRecord(SERIAL_PORT).use { socket ->
            socket.connect()
            socket.outputStream.write(bytes)
            socket.outputStream.flush()
            Thread.sleep(400)
        }
        try {
            once()
        } catch (_: java.io.IOException) {
            // A built-in printer often refuses the first connection after the till starts.
            Thread.sleep(300)
            once()
        }
    }

    override fun handleOnDestroy() {
        printing.shutdown()
    }

    companion object {
        const val BLUETOOTH = "bluetooth"
        const val LOCAL_NETWORK = "localNetwork"
        private const val KEY_NAME = "session"
        private const val CIPHER = "AES/GCM/NoPadding"
        private val SERIAL_PORT: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    }
}
