// Android lets no app on an x86 phone use the old "creat" call, and proot does not translate it; GNU tar makes its
// files with it. Arm phones never had that call. /etc/ld.so.preload puts this in front of libc's.
int open64(const char *path, int flags, ...);
int creat64(const char *path, unsigned mode) { return open64(path, 01101, mode); } // O_WRONLY | O_CREAT | O_TRUNC
int creat(const char *path, unsigned mode) { return creat64(path, mode); }
