// The buyer's receipt: one self-contained page, the same bytes for every order.
// The claim secret sits in the page's own address after the #, which a browser
// never sends; the script reads it there and asks the order route with it.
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
.go{display:inline-flex;align-items:center;justify-content:center;min-height:56px;padding:0 32px;border:1px solid #4df9ff;
background:#4df9ff;color:#000;font:600 18px/1.2 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-decoration:none;cursor:pointer}
.go:hover{background:#000;color:#4df9ff}
.go:focus-visible{outline:2px solid #fff;outline-offset:3px}
#note{margin:0;min-height:1.5em;font:400 14px/1.5 "JetBrains Mono",ui-monospace,monospace;color:#8a8f98}
@media (max-width:600px){.go{width:100%}main{justify-content:flex-start;padding-top:48px}}
`

const SCRIPT = `
(function () {
  var base = location.pathname.replace(/\\/receipt\\/?$/, '')
  // Only the leading run of secret characters: a payment page may add its own words after it.
  var claim = (/^#([A-Za-z0-9_-]+)/.exec(location.hash) || [])[1] || ''
  var $ = function (id) { return document.getElementById(id) }
  var show = function (view) {
    $('label').textContent = view.label
    $('label').className = view.bad ? 'bad' : ''
    $('name').textContent = view.name
    $('text').textContent = view.text
    $('pay').hidden = !view.payUrl
    if (view.payUrl) $('pay').href = view.payUrl
    $('file').hidden = !view.file
    document.title = view.name + ' \\u2014 ' + view.label
  }
  var views = {
    waiting: function (o) { return { label: 'Waiting for payment', name: o.title, payUrl: o.payUrl,
      text: 'When you have paid, your file appears here by itself. It can take a minute or two. You can leave this page open.' } },
    paid: function (o) { return { label: 'Paid', name: o.title + ', ' + o.copyNumber + ' of ' + o.editionSize, file: true,
      text: 'This copy is yours, and the file carries its number. Save this page\\u2019s address: it gives you the file again any time. Keep it to yourself, since whoever has the address has the file.' } },
    expired: function (o) { return { label: 'Payment page closed', name: o.title, bad: true,
      text: 'The time to pay ran out. If you did not pay, nothing was taken: go back to the shop and start again. If you did pay, keep this page: your file appears here as soon as the payment is found.' } },
    refund: function (o) { return { label: 'Sold out', name: o.title, bad: true,
      text: 'Your payment arrived after the last copy was taken, so there is no file for you. A person will refund you. Keep the order number at the bottom of this page.' } },
    review: function (o) { return { label: 'Payment being checked', name: o.title, bad: true,
      text: 'A payment arrived, but it does not match this order, so a person has to look at it. Keep this page and the order number at the bottom of it.' } }
  }
  var missing = { label: 'Order not found', name: 'This address is not complete', bad: true,
    text: 'Open the whole address you were given when you bought, including everything after the # sign.' }

  $('order').textContent = 'Order ' + base.split('/').pop()
  $('claim').value = claim
  $('file').action = base + '/file'
  var ask = function () {
    window.fetch(base, { headers: { 'X-Edition-Claim': claim }, cache: 'no-store' }).then(function (answer) {
      if (answer.status === 404) { $('note').textContent = ''; show(missing); return }
      if (!answer.ok) throw new Error('not now')
      return answer.json().then(function (order) {
        $('note').textContent = ''
        show(views[order.state](order))
        if (order.state === 'waiting') setTimeout(ask, 4000)
        else if (order.state === 'expired' || order.state === 'review') setTimeout(ask, 30000)
      })
    }).catch(function () {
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
<p id="text"></p>
<div><a id="pay" class="go" rel="noreferrer" hidden>Go to payment</a>
<form id="file" method="post" hidden><input id="claim" type="hidden" name="claim"><button class="go">Download the file</button></form></div>
<p id="note"></p>
<noscript>This page needs JavaScript to look up your order.</noscript>
</main>
<footer><span id="order"></span><span>Payment by MoonPay</span></footer>
<script>${SCRIPT}</script>
</body>
</html>
`

module.exports = { RECEIPT_CSP, RECEIPT_HTML }
