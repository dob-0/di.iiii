package xyz.distudio.iiii

import java.io.IOException

/** The Rust engine (android-arch/engine). Every call that can fail throws IOException with the engine's words. */
object Engine {
    init { System.loadLibrary("iiii_engine") }

    @JvmStatic @Throws(IOException::class) external fun folders(native: String, files: String)
    @JvmStatic @Throws(IOException::class) external fun unpack(fd: Int, offset: Long, len: Long, to: String)
    @JvmStatic external fun unpacked(): Long
    @JvmStatic @Throws(IOException::class) external fun useZone(zone: String)
    @JvmStatic @Throws(IOException::class) external fun startDi(port: Int)
    @JvmStatic external fun answers(port: Int): Boolean
    /** How often di had to be started again; -1 when somebody stopped it in Arch (`di down`). */
    @JvmStatic external fun restarts(): Int
    /** Sleeps as long as `restarts` says `seen` (true: it changed), or until the app ends di (false). */
    @JvmStatic external fun news(seen: Int): Boolean
    /** di copies the person's work or updates itself: that takes as long as it takes. */
    @JvmStatic external fun busy(): Boolean
    /** Start the di again that was stopped in Arch. */
    @JvmStatic external fun again()
    @JvmStatic external fun stopDi()
    @JvmStatic @Throws(IOException::class) external fun openTerminal(cols: Int, rows: Int): Int
    @JvmStatic @Throws(IOException::class) external fun resizeTerminal(fd: Int, cols: Int, rows: Int)
    @JvmStatic external fun endTerminal(fd: Int)
}
