// What one caller may do with one space's orders. They are between the buyers and
// the people of that space, so this is narrower than "may enter the space"
// (authAccess.js canAccessSpace) and is read from the account's own row on every
// request: the session's copy of a role or of the spaces can be a minute old
// (sessionDbSync.js), and a removed editor must be out at once.
const { hasRequiredAuthRole, isAuthScopeAllowedForSpace, isSpaceOwnerState } = require('../authAccess')

const NOTHING = Object.freeze({ read: false, manage: false })
const EVERYTHING = Object.freeze({ read: true, manage: true })

// `findUserById` reads the account's row. `isServerAdmin(subject)`: an admin the
// server itself knows, with no account: its admin token, the owner at the machine.
//   read    see the orders and set their status
//   manage  switch orders on and off, delete one for good
const createOrderRights = ({ findUserById, isServerAdmin }) => (state, space) => {
  if (!state?.authenticated || !space?.id) return NOTHING
  // di.bo acts for a person from a chat. Orders do not go there.
  if (state.actor === 'di.bo') return NOTHING

  const person = state.type === 'session' ? findUserById(state.subject) : null
  if (!person) {
    // Also here, and refused: an editor's API token, a sync key, the cookie of a
    // guest, the cookie of an account that was deleted.
    return hasRequiredAuthRole(state.role, 'admin') && isServerAdmin(state.subject) ? EVERYTHING : NOTHING
  }

  // Both must say so: the row now, and the login, which can be capped below its
  // person (a terminal's is an editor at most).
  const atLeast = (role) => hasRequiredAuthRole(state.role, role) && hasRequiredAuthRole(person.role, role)
  const manage = atLeast('admin') || isSpaceOwnerState(state, space)
  const everywhere = Boolean(state.isUnrestricted && person.isUnrestricted)
  const editor = atLeast('editor') && (everywhere || isAuthScopeAllowedForSpace(person.spaces, space.id))
  return { read: manage || editor, manage }
}

module.exports = { createOrderRights }
