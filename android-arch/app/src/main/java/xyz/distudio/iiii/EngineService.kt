package xyz.distudio.iiii

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.FileObserver
import android.os.IBinder
import android.os.SystemClock
import android.webkit.CookieManager
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.Proxy
import java.net.URL
import java.nio.file.Files
import java.security.SecureRandom
import java.util.TimeZone
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.concurrent.thread

/** Holds the engine while the app is open or in the background: first start unpacks Arch, then di runs. */
class EngineService : Service() {
    sealed interface State {
        data class Unpacking(val what: String, val percent: Int) : State
        data object Starting : State
        data object Ready : State
        data class Failed(val why: String) : State
    }

    companion object {
        const val PORT = 4111
        private const val CHANNEL = "di"
        private const val STOP = "stop"
        private const val AGAIN = "again"
        /** di's own name on any machine. Android's page view leads it to this phone itself, with no network. */
        const val HOME = "http://diiii.localhost:$PORT/"

        @Volatile var state: State = State.Starting
            private set(now) { field = now; onState?.invoke() }

        /** The window's ear: called from any thread. */
        @Volatile var onState: (() -> Unit)? = null

        /** Arch is unpacked and can be opened, whatever di does. */
        @Volatile var archIsHere = false
            private set

        fun start(context: Context) { context.startForegroundService(Intent(context, EngineService::class.java)) }

        /** The person wants the di back that did not start, or was stopped in Arch. */
        fun again(context: Context) { context.startForegroundService(Intent(context, EngineService::class.java).setAction(AGAIN)) }
    }

    private var worker: Thread? = null
    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onLinkPropertiesChanged(network: Network, link: LinkProperties) = writeNetwork(link)
        override fun onCapabilitiesChanged(network: Network, can: NetworkCapabilities) = writeFree(can.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED))
        override fun onLost(network: Network) { writeNetwork(null); writeFree(false) }
    }
    private var listening = false
    /** The network counts no megabytes: big things may come by themselves (bring-tools.sh). */
    private var free: Boolean? = null
    private val side by lazy { File(filesDir, "arch/opt/iiii") }
    /** A di started by hand in Arch may take the place of another between two looks: its key reaches the window at once. So does what `phone debug` asks. */
    private val newNote by lazy {
        object : FileObserver(side, MOVED_TO) {
            override fun onEvent(event: Int, name: String?) {
                if (name == "key") giveKey(note("key"))
                val answer = when (name) { "debug" -> Debugging::asked; "debug-ask" -> Debugging::stands; else -> return }
                Thread { try { replace(File(side, "debug-now"), answer(this@EngineService)) } catch (_: IOException) { } }.start() // a full phone: `phone` says that nobody answered
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            thread(name = "di-stop") {
                Engine.stopDi()
                Shell.end()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                android.os.Process.killProcess(android.os.Process.myPid())
            }
            return START_NOT_STICKY
        }
        try { showNotification() } catch (_: IllegalStateException) {
            // Android brings an ended app back by itself, but may refuse it the right to run on. The icon starts it again.
            stopSelf()
            return START_NOT_STICKY
        }
        if (worker == null) worker = thread(name = "di-start") { run() }
        else if (intent?.action == AGAIN && state is State.Failed) thread(name = "di-again") { Engine.again() }
        return START_STICKY
    }

    private fun run() {
        try {
            Engine.folders(applicationInfo.nativeLibraryDir, filesDir.path)
            if (!File(filesDir, "arch").exists()) unpack("arch", "arch", "di.stro")
            try { bringOurSide() } finally { archIsHere = true }
            newNote.startWatching()
            try { bringDi() } catch (e: IOException) {
                // No room for the newer di of an app update: the one the person has starts.
                if (!Files.isSymbolicLink(File(filesDir, "arch/root/.di/current").toPath())) throw e
                val why = "The newer di waits. ${e.message?.lineSequence()?.first()}"
                mainExecutor.execute { Toast.makeText(this, why, Toast.LENGTH_LONG).show() }
            }
            if (!listening) getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network)
            if (!listening) Debugging.keep(this)
            listening = true
            if (!File(side, "net.json").exists()) writeNetwork(null)
            Engine.startDi(PORT)
            do {
                state = State.Starting
                waitForDi()
                state = State.Ready
            } while (Engine.news(Engine.restarts()))
        } catch (e: Exception) {
            Engine.stopDi()
            worker = null
            state = State.Failed(e.message ?: e.toString())
        }
    }

    private fun waitForDi() {
        var before = Engine.restarts()
        var late = SystemClock.elapsedRealtime() + 120_000
        var strangers = 0
        while (!ourDiAnswers()) {
            val again = Engine.restarts()
            if (again < 0) {
                // `di down` in Arch. It stays down until the person taps here, or types `di up`.
                state = State.Failed("di was stopped in di.stro")
                if (!Engine.news(again)) throw IOException("di was stopped")
                state = State.Starting
                before = Engine.restarts()
                late = SystemClock.elapsedRealtime() + 120_000
                continue
            }
            if (Engine.busy()) late = SystemClock.elapsedRealtime() + 120_000
            if (again - before >= 3) throw IOException("di did not start:\n${lastWords()}")
            if (Engine.answers(PORT) && ++strangers > 20) throw IOException("di did not start:\nanother app on this phone holds its place (port $PORT)")
            if (SystemClock.elapsedRealtime() > late) throw IOException("di has not answered for two minutes:\n${lastWords()}")
            Thread.sleep(250)
        }
    }

    /**
     * Any app could sit on that port and say "alive". Only our di knows the key it made when it took the port (phone.cjs),
     * and proves it without telling it. A key whose di has ended is worth nothing: another app may have heard it since.
     */
    private fun ourDiAnswers(): Boolean {
        val key = note("key")
        if (key.isEmpty() || !File("/proc/${note("key-of").ifEmpty { "none" }}").exists()) return false
        val ask = "%016x".format(SecureRandom().nextLong())
        val proof = Mac.getInstance("HmacSHA256").run {
            init(SecretKeySpec(key.toByteArray(), algorithm))
            doFinal(ask.toByteArray()).joinToString("") { "%02x".format(it) }
        }
        return try {
            val answer = URL("http://127.0.0.1:$PORT/iiii/alive?$ask").openConnection(Proxy.NO_PROXY).apply { connectTimeout = 800; readTimeout = 800 }
            val said = answer.getInputStream().reader().use { from -> buildString { while (length < 200) append((from.read().takeIf { it >= 0 } ?: break).toChar()) } }
            (said == "alive $proof").also { if (it) giveKey(key) }
        } catch (_: IOException) { false }
    }

    private fun note(name: String) = try { File(side, name).readText().trim() } catch (_: IOException) { "" }

    private fun giveKey(key: String) = CookieManager.getInstance().setCookie(HOME, "iiii_key=$key; Path=/; HttpOnly; SameSite=Strict")

    /** What di said before it ended, for the person to read or send on. */
    private fun lastWords() = File(filesDir, "di.log").readLines()
        .filter { it.isNotBlank() && !it.startsWith("[iiii]") && !it.startsWith("    at ") }.takeLast(8).joinToString("\n")

    /** The few files with which the app starts di inside Arch: always those of this very app version. */
    private fun bringOurSide() {
        File(side, "open").mkdirs()
        File(side, "open").listFiles()?.forEach { it.delete() }
        for (name in assets.list("arch-side").orEmpty()) replace(File(side, name), assets.open("arch-side/$name").use { it.reader().readText() })
        Engine.useZone(TimeZone.getDefault().id)
    }

    /**
     * An app update brings its di along and lays it beside the one that runs. take-brought.mjs puts it in place, or leaves
     * it when the person has a newer one already, and notes that it is through. Arch itself and the person's work stay as they are.
     */
    private fun bringDi() {
        val version = assets.open("di.version").use { it.reader().readText().trim() }
        if (note("brought") == version) return
        val to = "arch/root/.di/versions/.app-$version"
        if (!File(filesDir, to).exists()) unpack("di", to, "di")
    }

    private fun unpack(part: String, to: String, what: String) {
        val needs = assets.open("$part.size").use { it.reader().readText().trim().toLong() } + (200L shl 20)
        val free = filesDir.usableSpace
        if (free < needs) throw IOException("This phone has %.1f GB free, and $what needs %.1f GB.\nMake room first.".format(free / 1e9, needs / 1e9))
        assets.openFd("$part.tar.zst").use { packed ->
            val total = packed.length
            val watch = thread(name = "di-progress", isDaemon = true) {
                try {
                    while (true) {
                        state = State.Unpacking(what, (Engine.unpacked() * 100 / total).toInt().coerceIn(0, 100))
                        Thread.sleep(200)
                    }
                } catch (_: InterruptedException) { }
            }
            try {
                Engine.unpack(packed.parcelFileDescriptor.dup().detachFd(), packed.startOffset, total, to)
            } finally {
                watch.interrupt()
                watch.join()
            }
        }
    }

    /** What Android hides from the programs in Arch: the name servers and this phone's network addresses. */
    @Synchronized private fun writeNetwork(link: LinkProperties?) = try {
        val arch = File(filesDir, "arch")
        val servers = link?.dnsServers.orEmpty().mapNotNull { it.hostAddress }.ifEmpty { listOf("1.1.1.1", "9.9.9.9") }
        val interfaces = JSONObject()
        for (card in NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()) {
            if (!card.isUp) continue
            val list = JSONArray()
            for (a in card.interfaceAddresses) {
                val ip = a.address.hostAddress?.substringBefore('%') ?: continue
                val four = a.address is Inet4Address
                list.put(JSONObject().put("address", ip).put("family", if (four) "IPv4" else "IPv6")
                    .put("netmask", mask(a.networkPrefixLength.toInt(), four)).put("mac", "00:00:00:00:00:00")
                    .put("internal", card.isLoopback).put("cidr", "$ip/${a.networkPrefixLength}"))
            }
            if (list.length() > 0) interfaces.put(card.name, list)
        }
        replace(File(arch, "etc/resolv.conf"), servers.joinToString("") { "nameserver $it\n" })
        replace(File(side, "net.json"), interfaces.toString())
    } catch (_: IOException) {
        // A card that went away while it was read, or a full phone: the notes of before stay until the next change.
    }

    private fun writeFree(now: Boolean) {
        if (now == free) return
        try { replace(File(side, "net-free"), if (now) "yes" else "no"); free = now } catch (_: IOException) { } // a full phone: nothing big comes
    }

    private fun mask(bits: Int, four: Boolean): String {
        val bytes = ByteArray(if (four) 4 else 16) { i -> (0xff00 shr (bits - i * 8).coerceIn(0, 8)).toByte() }
        return java.net.InetAddress.getByAddress(bytes).hostAddress.orEmpty()
    }

    private fun replace(file: File, text: String) {
        val next = File(file.path + ".new")
        next.writeText(text)
        next.renameTo(file)
    }

    private fun showNotification() {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "iiii is running", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, EngineService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        val note = Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.mark).setContentTitle("iiii is running on this phone")
            .setContentIntent(open).setOngoing(true).addAction(Notification.Action.Builder(null, "Stop iiii", stop).build()).build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(1, note)
    }
}
