'use strict'
// The address comes in the query string; only a web address becomes a link.
const params = new URLSearchParams(location.search)
const target = params.get('target') || ''
// A page that crashed 3 times (crashRetry.js) is not loaded again by itself.
if (params.get('code') === 'crashed') {
    document.querySelector('h1').textContent = 'This page stopped'
    document.querySelector('p').textContent = 'It stopped 3 times, so di.iiii does not load it again by itself.'
}
if (/^https?:\/\//i.test(target)) {
    document.getElementById('address').textContent = target
    document.getElementById('retry').setAttribute('href', target)
}
