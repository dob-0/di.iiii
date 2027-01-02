package xyz.distudio.iiii

import android.Manifest
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import java.io.File
import java.io.IOException

/**
 * Wi-Fi debugging, kept on for the person who works on this phone: Android turns it off at each restart and whenever the
 * Wi-Fi goes. Works only when the person gave the app the right to it by adb (`phone pair` in di.stro does), and on a
 * Wi-Fi that is new to it Android itself asks the person first.
 */
object Debugging {
    private const val SETTING = "adb_wifi_enabled"
    private const val LOOK = 1
    private const val RESTARTED = 2
    private val wifi = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build()

    private fun hasRight(context: Context) = context.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED
    /** Who switched Developer options off switched this off with them. */
    private fun developer(context: Context) = Settings.Global.getInt(context.contentResolver, Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) == 1
    private fun mayTurn(context: Context) = hasRight(context) && developer(context)
    private fun wanted(context: Context) = try { File(context.filesDir, "arch/opt/iiii/debug").readText().trim() != "off" } catch (_: IOException) { true }
    private fun turn(context: Context, on: Boolean) = Settings.Global.putInt(context.contentResolver, SETTING, if (on) 1 else 0)

    /** The app runs: it hears each Wi-Fi at once. The job looks when the app was ended, or the phone restarted. */
    fun keep(context: Context) {
        listen(context)
        look(context)
    }

    fun listen(context: Context) = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = joined(context, network)
    }.also { context.getSystemService(ConnectivityManager::class.java).registerNetworkCallback(wifi, it) }

    /** Once for each time the phone joins a Wi-Fi: who then turns it off, or says no to Android's question, is left alone. */
    @Synchronized private fun joined(context: Context, network: Network) {
        if (!mayTurn(context) || !wanted(context)) return
        val notes = context.getSharedPreferences("debugging", Context.MODE_PRIVATE)
        val join = "${Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, 0)}:${network.networkHandle}"
        if (notes.getString("join", null) == join) return
        turn(context, true)
        notes.edit().putString("join", join).apply()
    }

    /** `phone debug` in di.stro: how it stands. */
    fun stands(context: Context): String {
        if (!developer(context)) return "no-dev"
        if (Settings.Global.getInt(context.contentResolver, SETTING, 0) == 1) return "on"
        return if (!hasRight(context)) "no-right" else if (wanted(context) && !onWifi(context)) "no-wifi" else "off"
    }

    /** `phone debug on` or `off`: does what the note says, now, and answers how it stands. */
    fun asked(context: Context): String {
        look(context)
        val on = wanted(context)
        if (!developer(context)) return "no-dev"
        if (!hasRight(context)) return "no-right"
        if (on && !onWifi(context)) return "no-wifi"
        turn(context, on)
        if (!on) return "off"
        Thread.sleep(1500) // on a Wi-Fi that is new to it Android turns it off again at once, and asks the person
        return stands(context).let { if (it == "off") "asks" else it }
    }

    private fun onWifi(context: Context): Boolean {
        val networks = context.getSystemService(ConnectivityManager::class.java)
        @Suppress("DEPRECATION") return networks.allNetworks.any { networks.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true }
    }

    /** Every quarter of an hour, the shortest Android allows, also after a restart. */
    fun look(context: Context) {
        val jobs = context.getSystemService(JobScheduler::class.java)
        if (!mayTurn(context) || !wanted(context)) return jobs.cancel(LOOK)
        if (jobs.getPendingJob(LOOK) == null) jobs.schedule(JobInfo.Builder(LOOK, ComponentName(context, DebuggingJob::class.java)).setPeriodic(15 * 60_000).setPersisted(true).build())
    }

    fun restarted(context: Context) {
        if (!mayTurn(context) || !wanted(context)) return
        context.getSystemService(JobScheduler::class.java).schedule(JobInfo.Builder(RESTARTED, ComponentName(context, DebuggingJob::class.java)).setOverrideDeadline(0).build())
    }

    /** After a restart the phone may take a while to join its Wi-Fi; later a look at what is there is enough. */
    fun patience() = if (SystemClock.elapsedRealtime() < 10 * 60_000) 120_000L else 2_000L
}

class DebuggingJob : JobService() {
    private val main = Handler(Looper.getMainLooper())
    private val ears = HashMap<Int, ConnectivityManager.NetworkCallback>() // the two jobs may meet after a restart

    override fun onStartJob(job: JobParameters): Boolean {
        val ear = Debugging.listen(this)
        ears[job.jobId] = ear
        main.postDelayed({ rest(job); jobFinished(job, false) }, ear, Debugging.patience())
        return true
    }

    override fun onStopJob(job: JobParameters): Boolean { rest(job); return false }

    private fun rest(job: JobParameters) {
        val ear = ears.remove(job.jobId) ?: return
        main.removeCallbacksAndMessages(ear)
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(ear)
    }
}

class Restarted : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) Debugging.restarted(context)
    }
}
