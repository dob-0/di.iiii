// An order as a page may send it: a code and what was ordered, and nothing else.
// The buyer writes to the shop with the same code, so an order needs no name, no
// contact and no free note. Any other field is refused and not dropped: the
// page's author notices, and nothing about a person can slip in.
const sharp = require('sharp')

const MAX_PAYLOAD_LENGTH = 60000 // characters, so a few small pictures fit
const MAX_PIXELS = 8_000_000 // of all pictures of an order together: 32 MB of memory to show them

const ORDER_FIELDS = ['code', 'items', 'total', 'currency']
const ITEM_FIELDS = ['name', 'count', 'price', 'colors', 'pictures']

// A refusal for the person who sent or asked: a short code for the page, a plain sentence.
const refusal = (status, code, message) => Object.assign(new Error(message), { status, code })

const tooLarge = () => refusal(413, 'too_large', 'This order is too large to send. Try fewer or smaller pictures.')

// One no for a space that is not there, private, in the trash, switched off, a
// sandbox or the shared open space: the answer must not say which.
const notTaking = () => refusal(404, 'no_orders_here', 'Orders cannot be sent here.')

// Text only: a pattern alone would also take ['#cc3333'].
const isText = (pattern) => (value) => typeof value === 'string' && pattern.test(value)
const isCode = isText(/^[A-Z0-9][A-Z0-9-]{2,19}$/)
const isCurrency = isText(/^[A-Z]{3}$/)
const isColor = isText(/^#[0-9a-f]{6}$/i)
const isPicture = isText(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)

// Anybody can send a name, and it is drawn in the list. So: one line, nothing
// that turns the direction of the text around it, and at most 4 marks on one
// letter (Burmese needs them). A tower of accents climbs over the rest of the page.
const isLine = isText(/^(?=.*\S)[^\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]{1,80}$/u)
const isName = (value) => isLine(value) && !/[\p{M}\u200c\u200d]{5}/u.test(value)

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const isMoney = (value) => value === null || (Number.isFinite(value) && value >= 0)
const isListOf = (check, max) => (value) => Array.isArray(value) && value.length <= max && value.every(check)
const areColors = isListOf(isColor, 12)
const arePictures = isListOf(isPicture, 4)

const onlyThese = (value, fields, what) => {
  const other = Object.keys(value).find((field) => !fields.includes(field))
  if (other === undefined) return
  throw refusal(400, 'unknown_field', `${what} cannot have the field "${other.slice(0, 40)}", only ${fields.join(', ')}.`)
}

const readItem = (item) => {
  const no = (message) => refusal(400, 'bad_items', message)
  if (!isObject(item)) throw no('Every item must have a name and a count.')
  onlyThese(item, ITEM_FIELDS, 'An item')
  const { name, count, price = null, colors = [], pictures = [] } = item
  if (!isName(name)) throw no('The name of an item must be plain text of 1 to 80 characters, on one line.')
  if (!Number.isInteger(count) || count < 1 || count > 99) throw no('The count of an item must be a whole number from 1 to 99.')
  if (!isMoney(price)) throw no('The price of an item must be a number, 0 or more, or null.')
  if (!areColors(colors)) throw no('The colors of an item must be a list of at most 12, each like #cc3333.')
  if (!arePictures(pictures)) throw no('The pictures of an item must be a list of at most 4, each a png, jpeg or webp as a data URL.')
  return { name, count, price, colors, pictures }
}

/** What a page sent, checked, or a refusal that names the field. */
const readOrder = (body) => {
  if (!isObject(body)) throw refusal(400, 'bad_request', 'The order could not be read. Send it as JSON.')
  onlyThese(body, ORDER_FIELDS, 'An order')
  const { code, items, total = null, currency } = body
  if (!isCode(code)) throw refusal(400, 'bad_code', 'The code must have 3 to 20 capital letters, digits or -. Example: FOX-1234')
  if (!Array.isArray(items) || items.length < 1 || items.length > 30) throw refusal(400, 'bad_items', 'An order needs 1 to 30 items.')
  if (!isMoney(total)) throw refusal(400, 'bad_total', 'The total must be a number, 0 or more, or null.')
  if (currency !== undefined && !isCurrency(currency)) throw refusal(400, 'bad_currency', 'The currency must be 3 capital letters. Example: AMD')
  // Every field is there, always in this order: the same order sent twice is the same text.
  const order = { items: items.map(readItem), total, currency: currency ?? '' }
  const payload = JSON.stringify(order)
  if (payload.length > MAX_PAYLOAD_LENGTH) throw tooLarge()
  return { code, payload, pictures: order.items.flatMap((item) => item.pictures) }
}

const PICTURE_STARTS = /^(?:iVBORw0KGgo|\/9j\/|UklGR)/ // the first bytes of a png, a jpeg and a webp

/**
 * Refuses pictures that are not what they say, or too big to show. 51 characters
 * are enough for a webp that opens into 256 MB, and the list draws the pictures
 * by itself: one such order would close the page of everybody who reads it. And
 * a picture that moves could flash there. Only the head of a file is read here,
 * nothing is decoded.
 */
const checkPictures = async (pictures) => {
  let pixels = 0
  for (const picture of pictures) {
    const data = picture.slice(picture.indexOf(',') + 1)
    const bytes = Buffer.from(data, 'base64')
    const head = PICTURE_STARTS.test(data) && await sharp(bytes).metadata().catch(() => null)
    if (!head) throw refusal(400, 'bad_picture', 'One of the pictures cannot be read. Please try another one.')
    // sharp counts the frames of a webp, but takes a moving png for a still one: that has an acTL chunk.
    const moves = head.pages > 1 || (head.format === 'png' && bytes.includes('acTL'))
    if (moves) throw refusal(400, 'bad_picture', 'One of the pictures moves. Please use a still one.')
    pixels += head.width * head.height
    if (pixels > MAX_PIXELS) throw tooLarge()
  }
}

module.exports = { checkPictures, notTaking, readOrder, refusal, tooLarge }
