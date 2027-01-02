import SurfaceBar from './SurfaceBar.jsx'
import useLocalInstall from '../hooks/useLocalInstall.js'
import usePhone from '../hooks/usePhone.js'

function Places() {
    const localInstall = useLocalInstall()
    return <SurfaceBar phoneOnly isLocalInstall={localInstall.isLocal} />
}

/** A page with a head of its own (the chats, the legal pages, a lost address) keeps the bar under the thumb on a phone.
 *  Nothing of it is asked for or drawn on a wider screen. */
export default function PhonePlaces() {
    return usePhone() ? <Places /> : null
}
