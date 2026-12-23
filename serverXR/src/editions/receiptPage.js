// The buyer's receipt: one self-contained page, the same bytes for every order.
// The claim secret arrives in the page's own address after the #, which a browser
// never sends. The page keeps it in localStorage under the order id, because the
// buyer pays in this same tab and MoonPay sends them back to the address WITHOUT
// it. The address is cleaned only once the copy is paid and the browser has kept
// the secret; "Copy my receipt link" then gives the whole address again.
//
// The policy below allows this one script and this one style by their hashes and
// nothing else, so no text from an item's title can ever run.

const crypto = require('node:crypto')

const STYLE = `
@font-face{font-family:Inter;src:url(/fonts/inter-latin-wght-normal.woff2) format("woff2");font-weight:100 900;font-display:swap}
@font-face{font-family:"JetBrains Mono";src:url(/fonts/jetbrains-mono-latin-wght-normal.woff2) format("woff2");font-weight:100 800;font-display:swap}
*{box-sizing:border-box;border-radius:0}
[hidden]{display:none!important}
html{color-scheme:dark;background:#000}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;grid-template-rows:auto 1fr auto;background:#000;color:#fff;
font:400 18px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
header,footer{padding:20px clamp(20px,5vw,80px);font:400 14px/1.5 "JetBrains Mono",ui-monospace,monospace;color:#8a8f98;
display:flex;flex-wrap:wrap;gap:4px 32px;justify-content:space-between}
header{border-bottom:1px solid #1f1f1f}
footer{border-top:1px solid #1f1f1f}
header b{color:#fff;font-weight:400}
main{padding:32px clamp(20px,5vw,80px);display:flex;flex-direction:column;justify-content:center;gap:24px;min-width:0}
#label{margin:0;font:400 15px/1.5 "JetBrains Mono",ui-monospace,monospace;color:#4df9ff}
#label.bad{color:#ffb347}
h1{margin:0;font-weight:600;font-size:clamp(40px,8vw,120px);line-height:1.02;letter-spacing:-.03em;overflow-wrap:anywhere}
#text{margin:0;max-width:44em;color:#c9ccd2}
form{margin:0}
#price{margin:0;font:400 28px/1.3 "JetBrains Mono",ui-monospace,monospace}
#acts{display:flex;flex-wrap:wrap;gap:16px}
#link{width:100%;max-width:44em;min-height:48px;padding:0 12px;border:1px solid #8a8f98;background:#000;color:#fff;font:400 14px/1.5 "JetBrains Mono",ui-monospace,monospace}
.go{display:inline-flex;align-items:center;justify-content:center;min-height:56px;padding:0 32px;border:1px solid #4df9ff;
background:#4df9ff;color:#000;font:600 18px/1.2 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-decoration:none;cursor:pointer}
.go.quiet{background:#000;color:#4df9ff}
#contact{overflow-wrap:anywhere;text-align:center;padding:8px 32px}
.go:hover{background:#000;color:#4df9ff}
.go.quiet:hover{background:#4df9ff;color:#000}
.go:focus-visible{outline:2px solid #fff;outline-offset:3px}
#note{margin:0;min-height:1.5em;font:400 14px/1.5 "JetBrains Mono",ui-monospace,monospace;color:#8a8f98}
@media (max-width:600px){.go,#file{width:100%}main{justify-content:flex-start;padding-top:48px}}
`

const SCRIPT = `
(function () {
  var base = location.pathname.replace(/\\/receipt\\/?$/, '')
  var id = base.split('/').pop()
  var KEY = 'di-edition:' + id
  // A browser may refuse storage: then the first visit works from the address alone.
  var read = function (key) { try { return localStorage.getItem(key) || '' } catch (e) { return '' } }
  var write = function (key, value) { try { localStorage.setItem(key, value) } catch (e) { return false } return read(key) === value }
  var claim = (/^#([A-Za-z0-9_-]{43})/.exec(location.hash) || [])[1] || read(KEY)
  var kept = false
  var wentToPay = !!read(KEY + ':paying')
  var $ = function (name) { return document.getElementById(name) }
  var show = function (view) {
    $('label').textContent = view.label
    $('label').className = view.bad ? 'bad' : ''
    $('name').textContent = view.name
    $('price').textContent = view.price || ''
    $('price').hidden = !view.price
    $('text').textContent = view.text
    $('pay').hidden = !view.payUrl
    if (view.payUrl) $('pay').href = view.payUrl
    $('file').hidden = !view.file
    $('copy').hidden = !view.copy
    // The server lets only an email or an https address through.
    $('contact').hidden = !view.contact
    if (view.contact) {
      var isPage = view.contact.indexOf('https://') === 0
      $('contact').href = isPage ? view.contact : 'mailto:' + view.contact
      $('contact').textContent = isPage ? 'Contact the seller' : 'Write to ' + view.contact
    }
    document.title = view.name + ' \\u2014 ' + view.label
  }
  var priceOf = function (units) {
    var parts = (units / 1e6).toFixed(6).split('.')
    var cents = parts[1].replace(/0+$/, '')
    return parts[0] + (cents ? '.' + (cents + '0').slice(0, Math.max(2, cents.length)) : '') + ' USDC'
  }
  // Nobody is promised here unless there is somebody to reach.
  var KEEP = 'Keep your receipt link and order number.'
  var views = {
    waiting: function (o) {
      var view = { label: wentToPay ? 'Waiting for payment' : 'Ready to pay', name: o.title, price: priceOf(o.priceUsdc), payUrl: o.payUrl, copy: !kept }
      view.text = wentToPay
        ? 'If you have paid, your file appears here by itself. It can take a minute or two, so do not pay again. If you have not paid yet, the button takes you back to the payment page.'
        : 'Your own numbered copy, one of ' + o.editionSize + ', as a file to keep. You pay on MoonPay\\u2019s page and come back here for the file.'
      if (!kept) view.text += ' This browser cannot remember your order: copy your receipt link before you pay, and open it afterwards.'
      return view
    },
    paid: function (o) { return { label: 'Paid', name: o.title + ', ' + o.copyNumber + ' of ' + o.editionSize, file: true, copy: true,
      text: 'This copy is yours, and the file carries its number. Save your receipt link: it gives you the file again, on any device. Keep it to yourself, since whoever has the link has the file.' } },
    expired: function (o) { return { label: 'Payment page closed', name: o.title, bad: true, copy: true, contact: o.contact,
      text: 'The time to pay ran out. If you did not pay, nothing was taken: go back to the shop and start again. If you did pay, do not pay again: this page keeps looking for the payment. ' + KEEP } },
    refund: function (o) { return { label: 'Sold out', name: o.title, bad: true, copy: true, contact: o.contact,
      text: 'Your payment arrived after the last copy was taken, so there is no file for you. ' + (o.contact ? 'A person will refund you. If you write to them, give the order number at the bottom of this page. ' : '') + KEEP } },
    review: function (o) { return { label: o.contact ? 'Payment being checked' : 'Payment does not match', name: o.title, bad: true, copy: true, contact: o.contact,
      text: 'A payment arrived, but it does not match this order, so there is no file yet. ' + (o.contact ? 'A person has to look at it. If you write to them, give the order number at the bottom of this page. ' : '') + KEEP } },
    refunded: function (o) { return { label: 'Refunded', name: o.title, bad: true, copy: true, contact: o.contact,
      text: 'Your payment for this order was given back, so there is no file. ' + KEEP } }
  }
  var missing = { label: 'Receipt', name: 'Open the address you started from', bad: true,
    text: 'Use the browser you started in, or the whole receipt link, including everything after the # sign.' }

  $('file').action = base + '/file'
  $('pay').addEventListener('click', function () { wentToPay = true; write(KEY + ':paying', '1') })
  $('copy').addEventListener('click', function () {
    var link = location.origin + location.pathname + '#' + claim
    var byHand = function () {
      $('link').value = link
      $('link').hidden = false
      $('link').focus()
      $('link').select()
      $('note').textContent = 'Copy the link above and keep it.'
    }
    // No clipboard on a plain http address: show the link to copy by hand.
    if (!navigator.clipboard) return byHand()
    navigator.clipboard.writeText(link).then(function () { $('note').textContent = 'Copied. Keep it somewhere safe.' }, byHand)
  })
  // The whole address pasted into this same tab changes only its # part, which loads nothing by itself.
  window.addEventListener('hashchange', function () { location.reload() })

  var ask = function () {
    window.fetch(base, { headers: { 'X-Edition-Claim': claim }, cache: 'no-store' }).then(function (answer) {
      if (answer.status === 404) {
        // Something else after the #, but this browser knows the order.
        if (read(KEY) && read(KEY) !== claim) { claim = read(KEY); return ask() }
        $('note').textContent = ''
        return show(missing)
      }
      if (!answer.ok) throw new Error('not now')
      return answer.json().then(function (order) {
        if (!kept) kept = write(KEY, claim)
        $('order').textContent = 'Order ' + id
        $('claim').value = claim
        if ($('note').className) $('note').textContent = $('note').className = ''
        show(views[order.state](order))
        if (order.state === 'paid' && kept && location.hash) history.replaceState(null, '', location.pathname)
        if (order.state === 'waiting') setTimeout(ask, wentToPay ? 4000 : 15000)
        else if (order.state !== 'paid' && order.state !== 'refunded') setTimeout(ask, 30000)
      })
    }).catch(function () {
      $('note').className = 'retry'
      $('note').textContent = 'No answer from the server. Trying again.'
      setTimeout(ask, 10000)
    })
  }
  if (claim) ask()
  else show(missing)
})()
`

const hashOf = (text) => `'sha256-${crypto.createHash('sha256').update(text).digest('base64')}'`

const RECEIPT_CSP = [
  "default-src 'none'",
  `script-src ${hashOf(SCRIPT)}`,
  `style-src ${hashOf(STYLE)}`,
  "font-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'"
].join('; ')

const RECEIPT_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Your order</title>
<style>${STYLE}</style>
</head>
<body>
<header><b>di.iiii</b><span>Receipt</span></header>
<main aria-live="polite">
<p id="label">Looking up your order</p>
<h1 id="name">One moment</h1>
<p id="price" hidden></p>
<p id="text"></p>
<div id="acts"><a id="pay" class="go" rel="noreferrer" hidden>Go to payment</a>
<form id="file" method="post" hidden><input id="claim" type="hidden" name="claim"><button class="go">Download the file</button></form>
<button id="copy" type="button" class="go quiet" hidden>Copy my receipt link</button>
<a id="contact" class="go quiet" rel="noreferrer" hidden></a></div>
<input id="link" readonly aria-label="My receipt link" hidden>
<p id="note"></p>
<noscript>This page needs JavaScript to look up your order.</noscript>
</main>
<footer><span id="order"></span><span>Payment by MoonPay</span></footer>
<script>${SCRIPT}</script>
</body>
</html>
`

module.exports = { RECEIPT_CSP, RECEIPT_HTML }
