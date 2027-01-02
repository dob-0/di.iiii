package xyz.distudio.iiii

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.provider.MediaStore
import android.util.Base64
import android.webkit.JavascriptInterface
import android.widget.Toast
import java.io.IOException
import java.io.OutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * What di's page may do on the phone as in a browser: save files into Downloads/iiii, copy text. And it says whether it
 * shows a bar of its own.
 * Only assets/phone.js in di's own page knows `pass`; a foreign page shown inside one of di's cannot call this.
 */
class Phone(private val context: Context, private val pass: String, private val onBar: (Boolean) -> Unit) {
    private class Open(val at: Uri, val out: OutputStream)

    private val open = ConcurrentHashMap<Int, Open>()
    private val next = AtomicInteger()

    @JavascriptInterface fun bar(pass: String, own: Boolean) { if (pass == this.pass) onBar(own) }

    @JavascriptInterface fun copy(pass: String, text: String) {
        if (pass != this.pass) return
        context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("di", text))
    }

    @JavascriptInterface fun begin(pass: String, name: String, type: String): Int {
        if (pass != this.pass) return -1
        val about = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name.substringAfterLast('/').ifBlank { "di" })
            put(MediaStore.MediaColumns.MIME_TYPE, type.substringBefore(';').ifBlank { "application/octet-stream" })
            put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/iiii")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val at = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about) ?: return -1
        val out = context.contentResolver.openOutputStream(at) ?: return -1
        return next.incrementAndGet().also { open[it] = Open(at, out) }
    }

    @JavascriptInterface fun part(pass: String, id: Int, base64: String) {
        if (pass != this.pass) return
        open[id]?.out?.write(Base64.decode(base64, Base64.DEFAULT))
    }

    /** `problem` empty: the whole file came. Else nothing half-written stays behind, and the person is told. */
    @JavascriptInterface fun end(pass: String, id: Int, name: String, problem: String) {
        if (pass != this.pass) return
        val file = open.remove(id)
        var why = if (file == null && problem.isEmpty()) "the phone gave no place for it" else problem
        if (file != null) {
            try { file.out.close() } catch (e: IOException) { why = e.message ?: "$e" }
            if (why.isEmpty()) context.contentResolver.update(file.at, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            else context.contentResolver.delete(file.at, null, null)
        }
        val words = if (why.isEmpty()) "Saved in Downloads/iiii: $name" else "$name was not saved: $why"
        context.mainExecutor.execute { Toast.makeText(context, words, Toast.LENGTH_LONG).show() }
    }
}
