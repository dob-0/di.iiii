# fix/owner-page-scheme-2026-12-14

## 2026-12-14 — di's own page behind the owner's address router reads as http (owner N9429)

After #1453 the Models door passed curl but the real page still got 403 "cross-site request": the address router reaches di
over TLS, so the own-page check took the scheme from the socket (https) while the page's Referer/Origin is http://diiii.localhost.
Measured on the installed di: Referer http://diiii.localhost/admin through the router → "cross-site request".

- `ownPageRefusal(req, { routerScheme: true })` / `requireOwnerPage`: when the request is the owner at this machine through the
  router (isOwnerAtMachineRequest: loopback, X-Forwarded-Proto: http alone), the scheme is http. Chat terminals' and Models doors only;
  the laser door keeps the socket's scheme.
- Tests: own http page passes with routerScheme; without it (laser door) still refused; another site, a client mark, a foreign
  Host still refused. Control: 5 failed on the old guard.
