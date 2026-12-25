import { describe, expect, it } from 'vitest'
import {
    APP_PAGE_FILES,
    buildFilesPath,
    APP_PAGE_PREFERENCES,
    APP_PAGE_SCAN,
    APP_PAGE_SPACE_CONTENTS,
    buildScanPath,
    buildShareUrl,
    buildSpaceContentsPath,
    buildPreferencesPath,
    buildPublicProjectPath,
    buildProjectToolPath,
    buildVanityProjectPath,
    getAppLocationState,
    getBareReservedSegment,
    isProjectToolSegment,
    isReservedAppSegment,
    isSignInPath
} from './spaceRouting.js'

describe('spaceRouting', () => {
    it('builds the admin route with the space in the PATH, not a query parameter', () => {
        expect(buildPreferencesPath()).toBe('/admin')
        // Was '/admin?space=main'. A space is the level that owns the thing being
        // administered, so it belongs in the path — not in a parameter you could
        // delete and still be left with a valid address.
        expect(buildPreferencesPath('main')).toBe('/main/admin')
    })

    it('parses /{space}/admin, and every alias of it', () => {
        expect(getAppLocationState(new URL('https://example.com/wcc/admin'))).toEqual({
            page: APP_PAGE_PREFERENCES,
            spaceId: 'wcc'
        })
        expect(getAppLocationState(new URL('https://example.com/wcc/preferences')).spaceId).toBe('wcc')
    })

    it('still parses the old /admin?space= form — links already in the wild must not rot', () => {
        expect(getAppLocationState(new URL('https://example.com/admin?space=main'))).toEqual({
            page: APP_PAGE_PREFERENCES,
            spaceId: 'main'
        })
    })

    it('does not read a deeper path as the admin page', () => {
        // Only the bare two-segment form. /{space}/admin/anything stays free.
        expect(getAppLocationState(new URL('https://example.com/wcc/admin/extra')).page)
            .not.toBe(APP_PAGE_PREFERENCES)
    })

    it('treats both /admin and /preferences as the admin page', () => {
        expect(getAppLocationState(new URL('https://example.com/admin?space=main'))).toEqual({
            page: APP_PAGE_PREFERENCES,
            spaceId: 'main'
        })

        expect(getAppLocationState(new URL('https://example.com/preferences?space=debug-space'))).toEqual({
            page: APP_PAGE_PREFERENCES,
            spaceId: 'debug-space'
        })
    })

    it('builds direct project link paths', () => {
        expect(buildPublicProjectPath('br_id_ge', 'br-id-ge-camp')).toBe('/br_id_ge/p/br-id-ge-camp')
    })

    it('parses /:space/p/:projectId as a direct project link', () => {
        expect(getAppLocationState(new URL('https://example.com/br_id_ge/p/br-id-ge-camp'))).toEqual({
            page: 'editor',
            spaceId: 'br_id_ge',
            projectId: 'br-id-ge-camp'
        })

        expect(getAppLocationState(new URL('https://example.com/br_id_ge/p/'))).toEqual({
            page: 'editor',
            spaceId: 'br_id_ge'
        })
    })

    it('reserves product-owned route segments as space names', () => {
        expect(isReservedAppSegment('admin')).toBe(true)
        expect(isReservedAppSegment('beta')).toBe(true)
        expect(isReservedAppSegment('studio')).toBe(true)
        expect(isReservedAppSegment('gallery')).toBe(false)
    })

    // docs/architecture/SPEC_space_urls_and_portability.md — the bare
    // /{space}/{project} public link shape (resolved server-side, this only
    // classifies the URL).
    it('builds the vanity project link shape', () => {
        expect(buildVanityProjectPath('wcc', 'artistplace')).toBe('/wcc/artistplace')
    })

    it('classifies a bare two-segment path as a candidate project-slug route', () => {
        expect(getAppLocationState(new URL('https://example.com/wcc/artistplace'))).toEqual({
            page: 'editor',
            spaceId: 'wcc',
            projectSlugSegment: 'artistplace'
        })
    })

    it('never classifies /:space/studio or /:space/beta as a project-slug route — studio is claimed earlier by its own location parser, beta stays a reserved segment even though Beta itself was retired, and this must not misclassify either as a defense-in-depth guard', () => {
        expect(getAppLocationState(new URL('https://example.com/somespace/studio')).projectSlugSegment).toBeUndefined()
        expect(getAppLocationState(new URL('https://example.com/somespace/beta')).projectSlugSegment).toBeUndefined()
    })

    it('does not classify the /p/ shape (even a bare trailing /p/) as a project-slug route', () => {
        expect(getAppLocationState(new URL('https://example.com/br_id_ge/p')).projectSlugSegment).toBeUndefined()
        expect(getAppLocationState(new URL('https://example.com/br_id_ge/p/some-id')).projectSlugSegment).toBeUndefined()
    })

    // The tool doorway — append one word to a project link and it opens there.
    // Before this existed, every one of these URLs silently rendered the published
    // page and the address bar lied about what you were looking at.

    it('builds the doorway by appending the tool to a project link', () => {
        expect(buildProjectToolPath('wcc', 'artistplace', 'studio')).toBe('/wcc/artistplace/studio')
        expect(buildProjectToolPath('wcc', 'artistplace', 'raw')).toBe('/wcc/artistplace/raw')
    })

    it('knows the two doorway words and nothing else', () => {
        expect(isProjectToolSegment('studio')).toBe(true)
        expect(isProjectToolSegment('raw')).toBe(true)
        expect(isProjectToolSegment('STUDIO')).toBe(true)
        expect(isProjectToolSegment('beta')).toBe(false)
        expect(isProjectToolSegment('seed')).toBe(false)
        expect(isProjectToolSegment('')).toBe(false)
    })

    it('reads a trailing tool word as a doorway onto the project', () => {
        expect(getAppLocationState(new URL('https://example.com/wcc/artistplace/studio'))).toEqual({
            page: 'editor',
            spaceId: 'wcc',
            projectSlugSegment: 'artistplace',
            toolSegment: 'studio'
        })
        expect(getAppLocationState(new URL('https://example.com/wcc/artistplace/raw')).toolSegment).toBe('raw')
    })

    it('leaves the plain two-segment shape byte-identical — no doorway keys appear on a URL whose behaviour did not change', () => {
        expect(getAppLocationState(new URL('https://example.com/wcc/artistplace'))).toEqual({
            page: 'editor',
            spaceId: 'wcc',
            projectSlugSegment: 'artistplace'
        })
    })

    it('marks an unrecognised tail rather than silently dropping it', () => {
        const state = getAppLocationState(new URL('https://example.com/wcc/artistplace/banana'))
        expect(state.toolSegment).toBeUndefined()
        expect(state.hasUnknownTail).toBe(true)
        expect(state.projectSlugSegment).toBe('artistplace')
    })

    it('honours a tool word only as the LAST segment — /project/studio/extra is a tail, not a doorway', () => {
        const state = getAppLocationState(new URL('https://example.com/wcc/artistplace/studio/extra'))
        expect(state.toolSegment).toBeUndefined()
        expect(state.hasUnknownTail).toBe(true)
    })

    it('opens the doorway on the /p/ form too, so appending the tool works on the permanent link as well as the pretty one', () => {
        expect(getAppLocationState(new URL('https://example.com/wcc/p/some-id/studio'))).toEqual({
            page: 'editor',
            spaceId: 'wcc',
            projectId: 'some-id',
            toolSegment: 'studio'
        })
        expect(getAppLocationState(new URL('https://example.com/wcc/p/some-id/raw')).toolSegment).toBe('raw')
    })

    it('leaves the plain /p/ shape untouched — the two live prod links use it', () => {
        expect(getAppLocationState(new URL('https://example.com/main/p/main-dii-project'))).toEqual({
            page: 'editor',
            spaceId: 'main',
            projectId: 'main-dii-project'
        })
    })

    it('never turns /:space/studio into a doorway — a space-level lane is claimed by its own parser, and a project can never be named studio or raw anyway', () => {
        expect(getAppLocationState(new URL('https://example.com/wcc/studio')).toolSegment).toBeUndefined()
        expect(getAppLocationState(new URL('https://example.com/wcc/raw')).toolSegment).toBeUndefined()
    })
})

// A reserved word is reserved so that no space can ever be named it. That
// makes a bare `/make` or `/light` a question the server can only answer 404
// to — and the not-found card it produced blamed the spelling for a word
// spelled correctly. RootApp calls this last, after the lane routers.
describe('getBareReservedSegment', () => {
    const at = (pathname) => new URL(`https://example.com${pathname}`)

    it('names a bare reserved word', () => {
        expect(getBareReservedSegment(at('/make'))).toBe('make')
        expect(getBareReservedSegment(at('/light'))).toBe('light')
        expect(getBareReservedSegment(at('/light/'))).toBe('light')
        expect(getBareReservedSegment(at('/LIGHT'))).toBe('light')
    })

    it('says nothing about an ordinary space address', () => {
        expect(getBareReservedSegment(at('/'))).toBeNull()
        expect(getBareReservedSegment(at('/gallery'))).toBeNull()
        expect(getBareReservedSegment(at('/makers'))).toBeNull()
    })

    // The toybox's own address is three segments and belongs to makeRouting;
    // only the bare word is unclaimed.
    it('says nothing once the word has something after it', () => {
        expect(getBareReservedSegment(at('/gallery/make/proj'))).toBeNull()
        expect(getBareReservedSegment(at('/make/proj'))).toBeNull()
    })
})

// `/{space}/projects` — everything a space holds. The address existed since
// 2026-08-21 and rendered Studio's hub behind Studio's gate, so the one word
// that names a space's contents answered a visitor with a login wall.
describe('a space\'s contents address', () => {
    const at = (pathname) => new URL(`https://example.com${pathname}`)

    it('parses /{space}/projects as the space\'s own contents', () => {
        expect(getAppLocationState(at('/wcc/projects'))).toEqual({
            page: APP_PAGE_SPACE_CONTENTS,
            spaceId: 'wcc'
        })
        expect(getAppLocationState(at('/br_id_ge/projects')).spaceId).toBe('br_id_ge')
    })

    it('builds the address it parses', () => {
        expect(buildSpaceContentsPath('wcc')).toBe('/wcc/projects')
        expect(getAppLocationState(at(buildSpaceContentsPath('open'))).page).toBe(APP_PAGE_SPACE_CONTENTS)
    })

    // A tool is not a space. `/raw/projects` and `/studio/projects` are each
    // lane's own space-less form; reading them as the contents of a space named
    // after the tool would take an address away from a lane and hand it to a
    // space that can never exist.
    it('never reads a lane word as a space', () => {
        expect(getAppLocationState(at('/raw/projects')).page).not.toBe(APP_PAGE_SPACE_CONTENTS)
        expect(getAppLocationState(at('/studio/projects')).page).not.toBe(APP_PAGE_SPACE_CONTENTS)
        expect(getAppLocationState(at('/spaces/projects')).page).not.toBe(APP_PAGE_SPACE_CONTENTS)
    })

    // Deeper paths keep belonging to whoever owned them: the editor's own
    // address is /{space}/studio/projects/{id} and must not be swallowed here.
    it('claims the two-segment shape only', () => {
        expect(getAppLocationState(at('/wcc/projects/alla')).page).not.toBe(APP_PAGE_SPACE_CONTENTS)
        expect(getAppLocationState(at('/wcc/studio/projects/alla')).page).not.toBe(APP_PAGE_SPACE_CONTENTS)
    })
})

// `/login` was never a route: the address a teammate is SENT to fell through to
// the space lookup and answered "Nothing lives at “login” — there is no space
// with that address" above a sign-in form that worked. Walked as a guest,
// 2026-09-11.
describe('the sign-in address', () => {
    it('claims /login, with or without a trailing slash', () => {
        expect(isSignInPath({ pathname: '/login' })).toBe(true)
        expect(isSignInPath({ pathname: '/login/' })).toBe(true)
    })

    it('claims nothing else — a space may still have a page under that word', () => {
        expect(isSignInPath({ pathname: '/' })).toBe(false)
        expect(isSignInPath({ pathname: '/main/login' })).toBe(false)
        expect(isSignInPath({ pathname: '/login/extra' })).toBe(false)
        expect(isSignInPath({ pathname: '/logins' })).toBe(false)
    })

    it('is reserved, so no space or project can shadow it', () => {
        expect(isReservedAppSegment('login')).toBe(true)
    })
})

// `/{space}/files` — the space's files by kind, each with its editor (src/files/).
describe('the files address', () => {
    const at = (pathname) => new URL(`https://example.com${pathname}`)

    it('parses /{space}/files, and builds what it parses', () => {
        expect(getAppLocationState(at('/demo/files'))).toEqual({ page: APP_PAGE_FILES, spaceId: 'demo' })
        expect(buildFilesPath('demo')).toBe('/demo/files')
        expect(buildFilesPath('demo', { file: 'a b.md' })).toBe('/demo/files?file=a%20b.md')
        expect(getAppLocationState(at(buildFilesPath('demo'))).page).toBe(APP_PAGE_FILES)
    })

    it('reserves the word, never reads a lane as a space, claims two segments only', () => {
        expect(isReservedAppSegment('files')).toBe(true)
        expect(getAppLocationState(at('/demo/files')).projectSlugSegment).toBeUndefined()
        expect(getAppLocationState(at('/raw/files')).page).not.toBe(APP_PAGE_FILES)
        expect(getAppLocationState(at('/demo/files/extra')).page).not.toBe(APP_PAGE_FILES)
        expect(getAppLocationState(at('/files')).page).not.toBe(APP_PAGE_FILES)
    })
})

// `/{space}/scan` — the phone collecting a place (src/scan/ScanSurface.jsx).
// One shape, no list, no default space: a scan is always of ONE place, and the
// place is the space.
describe('the scan address', () => {
    const at = (pathname) => new URL(`https://example.com${pathname}`)

    it('parses /{space}/scan as the capture surface for that space', () => {
        expect(getAppLocationState(at('/moxir/scan'))).toEqual({
            page: APP_PAGE_SCAN,
            spaceId: 'moxir'
        })
    })

    it('builds the address it parses', () => {
        expect(buildScanPath('moxir')).toBe('/moxir/scan')
        expect(getAppLocationState(at(buildScanPath('br_id_ge'))).page).toBe(APP_PAGE_SCAN)
    })

    // Without the reservation the address parses as a project slug called
    // "scan" and heals to the published page — the phone would open the work
    // instead of the camera.
    it('reserves the word so no space or project can shadow the camera', () => {
        expect(isReservedAppSegment('scan')).toBe(true)
        expect(getAppLocationState(at('/moxir/scan')).projectSlugSegment).toBeUndefined()
    })

    // A lane is not a space, the same rule /{space}/projects lives under.
    it('never reads a lane word as a space', () => {
        expect(getAppLocationState(at('/raw/scan')).page).not.toBe(APP_PAGE_SCAN)
        expect(getAppLocationState(at('/studio/scan')).page).not.toBe(APP_PAGE_SCAN)
    })

    it('claims the two-segment shape only', () => {
        expect(getAppLocationState(at('/moxir/scan/extra')).page).not.toBe(APP_PAGE_SCAN)
        expect(getAppLocationState(at('/scan')).page).not.toBe(APP_PAGE_SCAN)
    })

    describe('buildShareUrl', () => {
        const here = window.location.origin

        it('is the platform address when the space has no domain', () => {
            expect(buildShareUrl({ spaceId: 'taronx', path: '/taronx/taronx-instruments' })).toBe(`${here}/taronx/taronx-instruments`)
            expect(buildShareUrl({ spaceId: 'taronx', domain: null, path: '/taronx' })).toBe(`${here}/taronx`)
        })

        it('is the space\'s own domain, without the space segment, when it has one', () => {
            expect(buildShareUrl({ spaceId: 'taronx', domain: 'yokozo.xyz', path: '/taronx/taronx-instruments' }))
                .toBe('https://yokozo.xyz/taronx-instruments')
            expect(buildShareUrl({ spaceId: 'taronx', domain: 'yokozo.xyz', path: buildPublicProjectPath('taronx', 'p1') }))
                .toBe('https://yokozo.xyz/p/p1')
            expect(buildShareUrl({ spaceId: 'taronx', domain: 'yokozo.xyz', path: '/taronx' })).toBe('https://yokozo.xyz/')
        })

        it('drops the space segment when it is the slug rather than the id', () => {
            expect(buildShareUrl({ spaceId: 'taronx', spaceSlug: 'sample-user-d', domain: 'yokozo.xyz', path: '/sample-user-d/x' }))
                .toBe('https://yokozo.xyz/x')
        })

        it('leaves a path alone whose first segment is not the space', () => {
            expect(buildShareUrl({ spaceId: 'taronx', domain: 'yokozo.xyz', path: '/elsewhere/x' })).toBe('https://yokozo.xyz/elsewhere/x')
        })
    })
})
