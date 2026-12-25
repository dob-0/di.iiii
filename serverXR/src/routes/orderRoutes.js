// Orders of one space, in two halves that index.js registers apart:
//
//   registerOrderSending   a visitor sends one from a space's page. No account,
//                          so it sits before the /api gates.
//   registerOrderRoutes    the list and the switch, after the gates. Each route
//                          asks orderRights.js again: the gates let every
//                          visitor read a public space.
const { checkPictures, notTaking, readOrder, refusal } = require('../orders/orderForm')
const store = require('../orders/orderStore')

const answerError = (res, next, error) => {
  if (error?.status && error?.code) return res.status(error.status).json({ error: error.message, code: error.code })
  return next(error)
}

function registerOrderSending(router, { sendLimiter, requireAuth, isOpenSpace }) {
  router.post('/api/spaces/:spaceId/orders', sendLimiter, async (req, res, next) => {
    try {
      const { spaceId } = req.params
      // No sign-in on this server = no way to keep orders private, so it takes none.
      if (!requireAuth() || isOpenSpace(spaceId) || !store.takesOrders(spaceId)) throw notTaking()
      const order = readOrder(req.body)
      await checkPictures(order.pictures)
      res.status(201).json({ ok: true, number: store.addOrder(spaceId, order) })
    } catch (error) {
      answerError(res, next, error)
    }
  })
}

function registerOrderRoutes(router, { requireAuth, loadSpaceMeta, isOpenSpace, rightsOf }) {
  // Runs `handler` for a caller who has the right it needs, else says why not.
  const withRight = (right, no, handler) => async (req, res, next) => {
    try {
      if (!requireAuth()) {
        throw refusal(403, 'needs_sign_in', 'This di has no sign-in, so it cannot keep orders private. Orders are off here.')
      }
      const space = await loadSpaceMeta(req.params.spaceId)
      if (!space) return res.status(404).json({ error: 'Space not found.' })
      const rights = rightsOf(req.authState, space)
      if (!rights[right]) throw refusal(req.authState?.authenticated ? 403 : 401, 'not_yours', no)
      handler(req, res, { space, rights })
    } catch (error) {
      answerError(res, next, error)
    }
  }
  const toRead = 'Only people who can edit this space and the admins can see its orders.'
  const gone = () => refusal(404, 'order_not_found', 'This order is not here any more.')

  router.get('/api/spaces/:spaceId/orders', withRight('read', toRead, (req, res, { space, rights }) => {
    const status = store.ORDER_STATUSES.includes(req.query.status) ? req.query.status : ''
    const before = Number(req.query.before) || null
    res.json({
      ...store.listOrders(space.id, { status, before }),
      counts: store.countByStatus(space.id),
      open: store.ordersOpen(space.id),
      space: { label: space.label || space.id, isPublic: space.isPublic },
      canManage: rights.manage
    })
  }))

  router.get('/api/spaces/:spaceId/orders/:orderId', withRight('read', toRead, (req, res, { space }) => {
    const order = store.getOrder(space.id, req.params.orderId)
    if (!order) throw gone()
    res.json({ order })
  }))

  router.patch('/api/spaces/:spaceId/orders/:orderId', withRight('read', toRead, (req, res, { space }) => {
    if (!store.setStatus(space.id, req.params.orderId, req.body?.status)) throw gone()
    res.json({ ok: true })
  }))

  router.delete('/api/spaces/:spaceId/orders/:orderId', withRight('manage', 'Only the owner of this space or an admin can delete an order.', (req, res, { space }) => {
    if (!store.deleteOrder(space.id, req.params.orderId)) throw gone()
    res.json({ ok: true })
  }))

  router.put('/api/spaces/:spaceId/orders/switch', withRight('manage', 'Only the owner of this space or an admin can switch orders on or off.', (req, res, { space }) => {
    const open = req.body?.open
    if (typeof open !== 'boolean') throw refusal(400, 'bad_request', 'Send { "open": true } or { "open": false }.')
    if (open && (space.kind !== 'normal' || isOpenSpace(space.id))) {
      throw refusal(409, 'wrong_space', 'A sandbox and the shared open space cannot take orders.')
    }
    store.setOrdersOpen(space.id, open)
    res.json({ open })
  }))
}

module.exports = { registerOrderRoutes, registerOrderSending }
