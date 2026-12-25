// The bundle's own copy of the pre-paint look step (2026-11-29). src/index.html sets
// <html data-look> before first paint; this repeats it from the bundle, first import
// of src/index.jsx, so a page served from an older or cached index.html (without the
// inline script) still gets the asked look — and before muiTheme.js picks its theme.
// Same inputs and order as the inline script; applying the same look twice is a no-op.
// bootLook also remembers ?look= when storage is blocked, drops it from the address,
// and follows a choice made in another tab (review-1 SHOULD-6, SHOULD-7, NIT-9).
import { bootLook } from './look.js'

bootLook()
