## 2027-01-02 — your own buttons on di's home page

- The owner can add buttons ("home doors") to the home page: a name and an address each. They stand after the
  built-in links on the local home, and at the top of Spaces for an admin on a hosted di.iiii. One component
  (`src/components/HomeDoors.jsx`), one route (`/api/home-doors`), one command (`di door`).
- An address can hold a key, so the list is narrower than the guest address it stands beside: on an own install only
  the person at the machine, by one of its own names, also when `di up --lan` has opened the device routes; on a
  hosted server an admin (the form says that every admin sees them), and nobody while auth is off; never a borrowed key
  (di.bo, a terminal login), and on an own install nothing a tunnel brought in. The file in the data folder is mode
  0600, answers are `no-store`, and no error or log line repeats an address.
- A fresh review found that two pasted lines became one wrong address, because `new URL()` drops line breaks; an
  address with a space, a line break or a hidden character is refused now, on the page and in `di door`.
- Found on the way: the server's error handler logged and answered with JSON.parse's own message, which quotes the
  body it was sent. A body that is not JSON now gets a fixed sentence (`docs/ai/known-fixes.md`).
- Not done: a hosted list and an own install's list are separate, and `di door` works on the own install only. The
  hosted front page (`/`) is the landing page, so there the buttons are one press further, under Spaces.
