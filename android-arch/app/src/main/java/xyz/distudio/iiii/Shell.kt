package xyz.distudio.iiii

import android.os.ParcelFileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/**
 * The command line in Arch. It belongs to the app, not to the window: a window that Android closes, or the person
 * swipes away, leaves the programs in it running, and the next window shows what they said meanwhile.
 */
object Shell {
    interface Screen {
        /** The person can see it now. What is said to an unseen screen waits here, so a long build runs at full speed. */
        val seen: Boolean
        fun draw(said: ByteArray)
        /** Returns when it is drawn: a program that says too much waits for the phone, as on any terminal. */
        fun waitDrawn()
        /**
         * All that the line said, in place of what the screen shows. Programs ask a terminal questions (fish does at each
         * prompt, and waits ten seconds): those in `missed` no screen has heard yet, so they are still to be answered.
         */
        fun drawAnew(answered: ByteArray, missed: ByteArray)
        fun ended()
    }

    private const val KEPT = 256 * 1024
    private val typing = Executors.newSingleThreadExecutor()
    private var line: ParcelFileDescriptor? = null
    private var screen: Screen? = null
    private var behind = false
    /** Some of what it missed is no longer kept. */
    private var gap = false
    private var cols = 80
    private var rows = 24
    private val past = ByteArray(2 * KEPT)
    private var size = 0
    /** Up to here a screen has drawn it. */
    private var heard = 0

    @Synchronized @Throws(IOException::class) fun attach(to: Screen, cols: Int, rows: Int) {
        screen = to
        this.cols = cols
        this.rows = rows
        if (line == null) start() else drawAnew(to)
    }

    @Synchronized fun detach(from: Screen) { if (screen === from) screen = null }

    /** The person looks at this screen again. */
    @Synchronized fun lookedAt(by: Screen) { if (screen === by) catchUp(by) }

    @Synchronized fun resize(cols: Int, rows: Int) {
        this.cols = cols
        this.rows = rows
        tellSize(rows)
    }

    fun type(text: String) = typing.execute {
        try { synchronized(this) { line }?.let { FileOutputStream(it.fileDescriptor).write(text.toByteArray()) } } catch (_: IOException) { }
    }

    /** With the app: the programs are told to close, and have two seconds for it. */
    fun end() { synchronized(this) { line }?.let { Engine.endTerminal(it.fd) } }

    private fun start() {
        size = 0
        heard = 0
        behind = false
        gap = false
        val fd = ParcelFileDescriptor.adoptFd(Engine.openTerminal(cols, rows))
        line = fd
        thread(name = "terminal") {
            val buffer = ByteArray(1 shl 16)
            val from = FileInputStream(fd.fileDescriptor)
            try {
                while (true) {
                    val n = from.read(buffer)
                    if (n <= 0) break
                    take(buffer.copyOf(n))?.waitDrawn()
                }
            } catch (_: IOException) {
                // A terminal whose shell has ended gives an error, not an end.
            }
            Engine.endTerminal(fd.fd)
            synchronized(this) {
                line = null
                screen?.let { catchUp(it); it.ended() }
            }
            fd.close()
        }
    }

    /** The screen that draws it now, if any does. */
    @Synchronized private fun take(said: ByteArray): Screen? {
        if (size + said.size > past.size) {
            past.copyInto(past, 0, size - KEPT, size)
            heard -= size - KEPT
            if (heard < 0) { heard = 0; gap = true }
            size = KEPT
        }
        said.copyInto(past, size)
        size += said.size
        val to = screen ?: return null
        if (behind || !to.seen) { behind = true; return null }
        to.draw(said)
        heard = size
        return to
    }

    /** What the screen missed comes on top of what it shows, so a program that fills the screen stays as it is. */
    private fun catchUp(to: Screen) {
        if (!behind) return
        if (gap) return drawAnew(to)
        behind = false
        to.draw(past.copyOfRange(heard, size))
        heard = size
    }

    private fun drawAnew(to: Screen) {
        behind = false
        gap = false
        var from = maxOf(0, size - KEPT)
        // What was cut begins with a whole line.
        if (from > 0) while (from < size && past[from - 1] != '\n'.code.toByte()) from++
        val missed = heard.coerceIn(from, size)
        to.drawAnew(past.copyOfRange(from, missed), past.copyOfRange(missed, size))
        heard = size
        // A program that fills the screen draws itself anew when the size changes.
        tellSize(rows - 1)
        tellSize(rows)
    }

    private fun tellSize(rows: Int) {
        try { line?.let { Engine.resizeTerminal(it.fd, cols, rows) } } catch (_: IOException) { }
    }
}
