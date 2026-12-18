import { SpaceCardPreview } from '../../studio/components/SpaceHub.jsx'

// THE OUTPUT LENS of a level brick: instead of the brick's name filling the
// card, the card shows what the brick puts out — the same picture the old
// /spaces cards drew (the owner's cover picture, else the brick's own page as
// a small ?preview=1 thumbnail, booted through the shared 12-slot queue).
// The picture is never interactive here: the card stays the drag / wire /
// double-click target, exactly as in the Names lens.
export default function BrickOutputBody({ card }) {
    if (card.outputCoverUrl) {
        return (
            <div className="raw-brick-output ssh-card-preview" aria-hidden="true">
                <img src={card.outputCoverUrl} alt="" loading="lazy" draggable={false} />
            </div>
        )
    }
    if (!card.outputHref) {
        return (
            <div className="raw-brick-output raw-brick-output--empty" aria-hidden="true">
                <span>nothing set as output yet</span>
            </div>
        )
    }
    return (
        <div className="raw-brick-output ssh-card-preview" aria-hidden="true">
            <SpaceCardPreview doorPath={card.outputHref} label={card.label} live onNoVisual={card.onNoVisual} />
        </div>
    )
}
