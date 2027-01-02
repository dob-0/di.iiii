// Single source of truth for the in-app Wiki / Help (/wiki).
//
// RULE: when you ship a user-facing feature or change user-visible behavior, add or
// update the matching article here and bump its `updated`. (See AGENTS.md / golden_rules.)
// The landing page lists no articles: it ends in one link to /wiki (2026-09-23).
//
// Article shape: { id, category, title, summary, body, tags, updated }
//   body: array of blocks — a string is a paragraph, one with line breaks is
//   code; { list: [...] } is a bullet list.

export const WIKI_CATEGORIES = [
    'Getting started',
    'Spaces & access',
    'Editing',
    'Studio',
    'For developers'
]

export const WIKI_ARTICLES = [
    {
        id: 'space-files',
        category: 'Editing',
        title: 'Files: every file of a space, by kind, with its editor',
        summary: 'Open /<space>/files to see every file of a space sorted into kinds, find one by name, see what it holds, and edit reports, tables, data and text right there. Every save is a new version you can go back to.',
        body: [
            'Files lists every file of a space once, by name, with its kind, its size and when it was last saved. The kinds on the left (Reports, Tables, Pages, Data, Text, Pictures, Sound, Video, PDF, 3D, Other) say how many of each the space holds; Find by name narrows the list, and the order can be newest, oldest, by name or by size. Choose a file to see what it holds on the right.',
            { list: [
                'Report (.md): what you write on the left, the page it makes on the right. On a phone, Write and Read switch between the two.',
                'Table (.tsv, .csv): the cells, with the first row as the header. Sort by a column with its arrow, add a row with + Row, remove one with ×. Cells you did not touch are saved exactly as they were.',
                'Data (.json): the text, with a check under it. A file that is not valid JSON is not saved, and the check says on which line and column it breaks.',
                'Text, logs and code (.txt, .log, .py, .js, .html and more): the code editor, with find (Ctrl/Cmd-F). A save keeps the line endings of every line you did not touch.',
                'Pictures, sound, video and PDF are shown and played; editing them comes later. A 3D model opens in Studio.'
            ] },
            'Save (or Ctrl/Cmd-S) keeps a new version and never overwrites the old one. History lists every version, newest first, with its date and size; View shows one, Restore makes it the newest again. If someone else saved while you were editing, your save is refused and your text stays, so nothing is lost on either side; "Save mine on top of theirs" first names their version (when, size, who) and asks once. A text file that is not UTF-8 (an old Latin-1 file, say) opens read only, because editing it would change its bytes.',
            'Files opens for people who work in the space; the space\'s own page shows Files in its top bar for them.'
        ],
        tags: ['files', 'editor', 'report', 'table', 'tsv', 'csv', 'json', 'markdown', 'versions', 'history', 'restore'],
        updated: '2026-12-06'
    },
    {
        id: 'ask-di',
        category: 'Getting started',
        title: 'Ask di: a question box, no terminal',
        summary: 'Type a question at the top of the Wiki and get the pages that answer it, with a link to each. It runs in your browser and sends nothing anywhere.',
        body: [
            'Ask di is the box above the Wiki. Type a question the way you would say it, such as "how do I join a space?", and press Ask. It shows the three pages that fit best, the sentence in each that matches, and a link to the page.',
            'It reads only what is already public: the Wiki, the public pages about what di.iiii is, and the Support page. It does not read spaces, accounts or anything behind sign-in, and it does not write new answers: what you see is our own text.',
            'The search runs on your device. The question is not sent to a server and no model is called, so there is no cost and no account. If nothing fits, it says so; then write to info@thedi.studio.',
        ],
        tags: ['ask', 'question', 'search', 'help', 'no terminal', 'getting started'],
        updated: '2026-11-09'
    },
    {
        id: 'studio-frame',
        category: 'Editing',
        title: 'The Editor\'s frame and your scene',
        summary: 'The panels, buttons and bars around the viewport wear di.iiii\'s own colours and square corners. What your project draws inside the viewport keeps its own colours.',
        body: [
            'The Editor\'s frame is di.iiii\'s: one cyan, a near-black ground, and rectangles for every button, tab, badge, switch and slider. A project\'s scene is yours: its background, its objects and their colours look exactly as you set them, with or without the frame around them.',
            'A slider\'s thumb is a small upright bar with a dark rim, so it stays visible over the filled cyan line. The whole 24 px row of a slider takes a click or a touch, not only the thin line. A switch is a square in a rectangle: grey when off, cyan when on. Controls have sharp corners; the only round mark is the connection light.',
            'On the Spaces page, the view you are on (Grid, List, Map) is lit, a row you reach with the keyboard is lit too, and a public space is drawn light grey, because cyan means live. A space\'s address is printed in grey; green is kept for what is live.',
            'The Editor\'s smallest text is 12 px. Window buttons (fold and close) are at least 28 px, 44 px on a touch screen, with a gap between them; a closed window comes back from the Windows row of the control panel.',
        ],
        tags: ['studio', 'editor', 'frame', 'colours', 'slider', 'switch', 'look'],
        updated: '2026-10-29'
    },
    {
        id: 'auto-fly',
        category: 'Editing',
        title: 'Auto fly: a drone flight through the room',
        summary: 'One button flies the camera through the room like an FPV drone: in at eye height, low over the floor, round the DJ, up under the truss and back. Touch anything and it is yours again.',
        body: [
            'On a room page, Auto fly sits beside Walk / Fly (in the Studio it is in the view bar, after X-ray). Press it and the camera flies a closed lap while the show keeps playing: a slow rise from the entrance, a fast low pass over the dance floor, a banked turn round the DJ, a climb under the truss through the beams and a dive back. The camera leans into every turn like a quad, up to 25 degrees, and goes up to 6 m/s on the straights.',
            'Any input ends it where it is: a click or touch, the wheel, a key (Esc too), or the button again. The camera stays where the flight left it, level, and you carry on from there. A small “flying · tap to take the controls” line says so while it runs. Add ?fly=1 to the address and the page opens already flying, which is the way to show someone the work. It runs on a phone too, at Low quality.',
            'The flight never leaves the room: every point of the path is at least 0.8 m inside the walls and under the roof, and at least 1.2 m above the floor; it passes under the rig, not through it. The route is computed from the room itself (its frame, the DJ riser, the rig, the entrance); nothing in it is specific to one production. A room shorter than 10 m on its short side gets one slow oval instead of the full route.',
            'A room with doors and no stage gets a tour instead of the drone: the camera glides level at walking pace, halts in front of each door looking into it, and turns to the next, round the room. It never leans, and anything standing in its way it rises over. A room with doors but no building (walls or a model) flies too: the tour keeps to the space the doors span.'
        ],
        tags: ['auto fly', 'drone', 'fpv', 'camera', 'view page', 'show'],
        updated: '2026-10-25'
    },
    {
        id: 'head-light',
        category: 'Editing',
        title: 'Head light: a flashlight that follows your view',
        summary: 'A project can give people who walk in it a flashlight. It points where they look, starts off, and is switched with L on a computer or a square Head light button on a phone.',
        body: [
            'The head light is a warm white cone about 35 degrees wide that reaches about 10 m and fades with distance. It sits at the visitor\'s eye and points where the eye points, so it is the visitor\'s own light and nobody else sees it. It is off when they start walking.',
            'On a computer press L to switch it on and off. On a phone tap the square Head light button by the Fly button. Fly is where it always was: the F key and its button.',
            'A project turns it on in its document: worldState.headLight = { enabled: true } (a setWorldState op). Without it there is no light and no button, and L does nothing; F flies in every project.',
            'In High quality the light casts a shadow. On a phone (Low quality) there are no shadows, so the beam also reaches things behind a wall; the visitor cannot see them, because the light sits at their eye. It has not been tried in a headset, and a headset has no key or button to switch it on.'
        ],
        tags: ['head light', 'flashlight', 'torch', 'walk', 'dark', 'light', 'phone', 'keyboard', 'quality'],
        updated: '2026-10-28'
    },
    {
        id: 'view-page-controls',
        category: 'Editing',
        title: 'What visitors see on the view page',
        summary: 'The view page opens clear: the scene, and a few small controls. You choose which controls exist; a visitor opens the rest.',
        body: [
            'A view page starts with nothing covering the scene: one small Versions chip, a SHOW chip, a Scenes control at the bottom and a Display chip. Each is closed; a click opens it, and the page remembers what that visitor opened — on their device only.',
            'In Studio, Project > “What visitors see” has one switch per part: the Versions chip, the SHOW chip, the scene bricks, Walk / Fly and Quality, the views bar and the layers. Off removes the control from the view page. For a production the choice is shared by every version, like the views. “Edit in Studio” appears only for someone who can edit that space.',
            'The Studio’s own Scenes window is folded until you open it.'
        ],
        tags: ['view page', 'visitors', 'controls', 'studio', 'scenes', 'versions', 'minimal'],
        updated: '2026-10-13'
    },
    {
        id: 'glossary',
        category: 'Getting started',
        title: 'The words, in one place',
        summary: 'Every word di.iiii uses for its own parts, one line each. One word, one meaning.',
        body: [
            'di.iiii uses each of these words for exactly one thing. If you know the list, the rest of the wiki reads without guessing.',
            { list: [
                'space — a place that is yours: an address, a guest list, and everything in it.',
                'project — one thing you make inside a space.',
                'canvas — the surface your nodes sit on.',
                'node — one card on the canvas.',
                'port — where a wire attaches to a node.',
                'wire — what runs between two ports.',
                'object — one thing standing in the scene.',
                'scene — the 3D place you can be inside.',
                'page — a published web page (HTML/CSS/JS). Never a project.',
                'Studio — the one you walk into for the editing panels. It is also a node, so you can place one on a canvas.',
                'di.iiii — the whole thing. Spaces live in it.'
            ] },
            'And five that carry their own meaning, each with an article of its own:',
            { list: [
                'the commons — the shared, public file library across all of di.iiii: publish one file, anyone can reuse it.',
                'sandbox — the one private space every visitor gets, account or not.',
                'Open Space — the one shared space anybody can build in, together, live.',
                'slug — the clean public name in a link (/wcc/artistplace) instead of an id.',
                'inscription — one line a visitor leaves in a space that opted into open inscriptions.'
            ] },
            'A word on the site that is not here and not obvious is a mistake in the writing — say so at info@thedi.studio.'
        ],
        tags: ['glossary', 'words', 'vocabulary', 'basics', 'getting started'],
        updated: '2026-08-19'
    },
    {
        id: 'loading-ring',
        category: 'Getting started',
        title: 'The loading ring',
        summary: 'Every wait in di.iiii shows the same ring, so a page that is still working never looks broken.',
        body: [
            'Whenever di.iiii is waiting for something — a room, a project, a list, your sign-in — you see one thin white ring turning on black. It is the same ring everywhere: the room page, Studio, the space pages, the lists in Preferences.',
            'A short line under the ring says what is loading, for example “loading the room”. If the wait lasts more than 8 seconds a second, dimmer line appears — “still waiting for the scene file…” — so a slow connection or a stuck server is seen as that, never mistaken for a finished black page. If it stays for long, reload; if it keeps coming back, the line tells you what to report.',
            'If the wait lasts 6 seconds and five or more other tabs of this site are open, the line says “too many tabs of this site are open — close one”. Browsers allow only a few live connections to one site on a plain-HTTP address, and many open tabs use them all, so the page cannot get its own. Close some tabs and it goes on by itself.'
        ],
        tags: ['loading', 'wait', 'spinner', 'ring', 'black screen', 'tabs'],
        updated: '2026-10-20'
    },
    {
        id: 'spaces-and-projects',
        category: 'Getting started',
        title: 'Spaces & projects',
        summary: 'How di.iiii is organized: a space is a place that is yours, and a project is one thing you make inside it.',
        body: [
            'On the Spaces page a card without a picture shows a calm still with the space’s name and its one line. Press the picture and the scene opens right there, in one step. The wiki and the help pages are flat. The front page stands in the moving scene on a wide screen and shows a still of it on a phone or when your system asks for less motion (add ?scene=0 for the still); its door “Step inside” walks into the scene, and under it is the index of spaces, each with its address. The front page as it was before 29 November 2026 is still at /?landing=classic. To see the moving scene on the wiki anyway, add ?scene=1 to the address; to have the cards draw a live picture each, add ?previews=live to /spaces.',
            'A space is a place that is yours: an address, a guest list, and everything in it — projects, uploaded files, collaborators, and the rules about who gets in.',
            'A project is one thing you make inside a space. A space can hold many projects, and one of them can be marked as the space’s published (live) project.',
            'The address of a project always begins with its space. The editor addresses put the tool first for historical reasons, which is why the shortcut below exists — it is the one that reads the way the product is actually arranged:',
            { list: [
                '/<space>/projects — everything in a space, listed, each thing saying whether it is a scene or a page. Open to whoever the space is open to: on a public space no sign-in is needed. This is the one to use — the list belongs to the space, not to whichever tool you are holding.',
                '/spaces — all of your spaces. A card opens the space itself (its name is the link); Edit on the card opens the Studio, Manage keeps the settings',
                '/<space>/studio — the same projects in Studio, where you make them: New project, drafts, shelves and the trash are here, and a card opens its project in Studio; the trash is always there, also when empty — deleted things wait 30 days',
                '/<space>/raw/projects — the same projects, for the node editor: a card opens its project on the node canvas',
                '/<space>/studio/projects/<id> — the editor for one project',
                '/<space>/<project>/studio — the same project, open for editing. Add /raw instead for the node editor. This works on any project link: take the address you are looking at and add the word. It is a shortcut, not a second address — the bar heals to the editor’s own link once it opens.',
                '/<space> — the public viewer for a space’s published project',
                '/<space>/p/<id> — the public viewer for any single project (on a public space, no login needed — share a draft or a second project without moving the published pointer)'
            ] },
            'A wrong address says so. A project name that is not in the space opens a card that says “There is no project called … in the space …”, naming the space, with a button to what is in the space; it never opens some other project under the wrong address. An address with no space behind it says “We could not find …”, and every such card has the same three ways out: Go to the front page, See spaces, Get help. A space with nothing in it says “Nothing here yet.”; a visitor also reads “The owner has not shown anything.”, and the owner reads the way to make the first project instead. If a page stops working while it draws, it says so, and the technical detail for whoever helps you sits under Details for helpers.'
        ],
        tags: ['spaces', 'projects', 'basics', 'contents'],
        updated: '2026-11-29'
    },
    {
        id: 'everything-in-a-space',
        category: 'Getting started',
        title: 'Everything in a space',
        summary: 'A space shows all of its work at /<space>/projects, and each thing says whether it is a scene or a page.',
        body: [
            'A space has one published project — the thing its address opens on. That is the front door, and until 2026-09-10 it was also the only way in: a visitor could reach the published project and nothing else, however much else the space held.',
            'On this copy that meant 114 projects with real work in them that no click reached from anywhere. Most were not stray — they sat behind front pages that themselves had no address anybody linked to.',
            '/<space>/projects is now the space’s own contents. One list, in one order, one line each:',
            { list: [
                'the name, as a link straight to the work',
                'Scene or Page — read from the project’s own presentation setting, not guessed. A scene is the 3D place you can be inside; a page is a published web page. A scene set to one fixed view still says Scene, and adds “one view”.',
                'when it was last touched',
                'and the one row marked “the way in”, which is the project the space’s bare address opens on'
            ] },
            'It is open on exactly the terms the space is. A public space’s contents are public; a private space’s contents stay behind the same sign-in as the space. Work that is not on show is never listed to anybody: a draft, an archived project and anything in the trash are absent, and that is enforced by the server, not by the page.',
            'Two ways in. Every card on /spaces carries an “Everything inside” line, and inside a public room a second corner mark next to “Made with di.iiii” opens the same list — it appears only when there is more than one thing in the space, because a room that is the whole of its space has nothing to send you to.',
            'A space holding one thing, and that thing being the front door, sends you to the room instead. A list whose only row is the room you would already be standing in says less than the room does.',
            'Filing is somewhere else. Drafts, archived work, shelves and the trash live in Studio, at /<space>/studio, and this page only says so — to somebody who could already get in.',
            'A page that is code is listed too. Two of di.iiii’s own exhibitions have a front page written as code rather than made in the editor — the WCC landing at /wcc is one — so no database row exists for it and a list built by asking the server what a space holds could not see it. It is listed all the same, first, as the way in: the real page, not a copy of it. Being code is what it is, not where it hides — it opens like any other row, and it is changed by changing the code.',
            'FOR A MEMBER, THE SAME PAGE HAS DOORS AND SHELVES. A member is someone who can edit the space. A visitor sees the page exactly as described above, and nothing more is asked of the server for them.',
            { list: [
                'A door strip sits under each project, and on each project card in Studio and in Nodes: Perform, Studio and Nodes, and Projection and Light when the project holds them (with All tools on, they are always offered). One press goes straight to that tool for that project, so the deck is one press away instead of three to five. Perform opens in the layout the show chose, or the one you used last; it never forces one. On a hosted install the Light door opens the page that says where the lighting desk lives, not a desk for that project.',
                'A project that is a page, made of code, gets no doors: there is nothing in it for these tools to open. On a card, the door for the tool the card already opens is left out.',
                'When the space has shelves, the page groups its projects under a heading for each shelf, in the shelves’ own order, and anything not on a shelf comes last under “Not on a shelf”. A shelf with nothing on show says “Nothing on show on this shelf.” A space with no shelves looks as it did before. If the shelves cannot be loaded, the list stays flat and says “The shelves did not load, so this list is not grouped.” If what each project holds cannot be loaded, the page says “What each project holds did not load, so Projection and Light doors may be missing.” Inside an embed the page stays the plain list.',
                'The strips and headings appear a moment after the rows, once the member’s own list has answered.',
                'The list that Nodes opens at space level now says what it is: “Pick a project. A card opens it in Nodes.” The Studio list says the same with Studio. It is a picker, and the card you press opens that project in that tool.'
            ] },
            'NODES ON THE TOP BAR OPENS YOUR LAST PROJECT. On a space’s own page, the bar’s Nodes goes straight to the project you last stood in inside that space, on this device (a new tab on the same laptop does it too), instead of the list. If you have not been in one in that space, or that project is no longer in the space, it opens the list as before. On the Nodes list itself the bar is not drawn. To reach the list from a project: Nodes’ “Projects” button in its ⋯ menu, Studio’s “Nodes” button on its list, or the address /<space>/raw/projects. Tools and Wiki already carried you into the project you were in, and still do. Studio’s link on the bar is unchanged.'
        ],
        tags: ['spaces', 'projects', 'contents', 'visitors', 'published', 'scene', 'page', 'code', 'doors', 'perform', 'shelves', 'members', 'nodes', 'bar', 'last project'],
        updated: '2026-11-12'
    },
    {
        id: 'the-front-door',
        category: 'Getting started',
        title: 'The front door',
        summary: 'di.iiii\u2019s own page is the room it describes \u2014 pressing Step inside moves the camera rather than loading anything.',
        body: [
            'The page at the bare address is a page you read and scroll like any other. It is also the room. The wordmark, the line under it, the buttons and the sections are laid out in the room\u2019s own space, each at its own distance, and the view starts square on to them \u2014 which is why it looks flat.',
            'Press Step inside and nothing loads. The room is already on screen behind the page, so the door is a camera move \u2014 and at that moment the page stops being a page. Every part of it becomes a real thing in the room, with weight: the wordmark, the line, the buttons all fall and turn over, the doors pass in front of them and the far ones go soft in the room\u2019s haze. As you arrive the fallen page is cleared away \u2014 it fades and sinks into the floor \u2014 so you are left standing in the room with the doors in view, and nothing lying across them. On a phone held upright you arrive a few steps further back, far enough that all of the doors fit on the screen. It is one continuous shot, not a page change, and the address does not move.',
            { list: [
                '/ \u2014 the front door: the page, with the room behind it.',
                '/?room=1 \u2014 the room on its own, without the page. For anyone who wants the space and not the door.',
                '/main \u2014 the old address of that same room. It still resolves and always will, and it still opens the room; the name just never reaches the address bar.'
            ] },
            'Going anywhere else from here is one move too \u2014 a door in the room, one of the featured exhibitions, The Spaces, Open Jam, or a card on the Spaces page. What you are looking at stays on screen and the view pushes slowly in toward what you pressed, until the place you are going to has drawn its first frame; then that place comes up in its stead. There is no black screen with a spinner in between, and no effect laid over it \u2014 it is the same quiet move every time, only its timing breathes a little from one visit to the next.',
            'A door can show where it leads. Give a door a picture (the same media slot an image uses) and the picture fills the door\u2019s opening \u2014 the round door or the standing frame \u2014 a little veiled until you point at it, then clear. A door with no picture keeps its own colour, as before. A door can also invite: in its own colour a ripple spreads out from it and arrows slide in from both sides, so it reads as a place to go from across the room; with reduced motion they stand still.',
            'If your system asks for reduced motion, the door does not fly you anywhere: you arrive at the same place immediately, and nothing falls. Going through a door is a short plain fade. The destination is never different, only the journey.',
            'On a phone the room is not loaded until you ask for it \u2014 a passive visit should not pay for a 3D engine it is not going to show \u2014 so the first press waits a moment for it to arrive before the flight begins.',
            'Everything on the page can be reached with the tab key, and whatever you are on is ringed in cyan. While the door is opening, what falls past you is a picture of the page you were reading, drawn as flat pieces in the room itself \u2014 not a second set of its controls, so nothing in the flight can be tabbed to or read twice by a screen reader.',
            'The address is diiii.xyz. A link or a printed code that names the old studio address still reaches the same place; new links name diiii.xyz.'
        ],
        tags: ['landing', 'basics', 'navigation', 'room', 'walk', 'address'],
        updated: '2026-10-25'
    },
    {
        id: 'studio-mouse-navigation',
        category: 'Editing',
        title: 'Moving the view: Studio or Blender mouse',
        summary: 'Studio\u2019s 3D view can be moved the Studio way (the default) or the way Blender does it. Choose in Shift+? \u2192 Shortcuts.',
        body: [
            'The default never changes unless you change it: drag to orbit, right-drag to pan, scroll or middle-drag to zoom toward the pointer. On a touch screen, one finger orbits and two fingers pinch and slide.',
            'If your hands know Blender, open the help with Shift+?, go to Shortcuts, and pick Blender under Mouse navigation. Then the middle mouse button orbits, Shift with the middle button pans, Ctrl with the middle button zooms, and the wheel zooms toward the pointer. The left button no longer moves the view, so it is free for picking things. Without a middle button, hold Alt with the left button: Alt orbits, Shift+Alt pans, Ctrl+Alt zooms. Touch stays the same.',
            'In the Blender setting the view turns, slides and zooms around the surface under the pointer instead of a fixed point in the middle. Tick Orbit around selection to turn around what you selected instead.',
            'The choice is kept in this browser on this device only. The table under it always shows the mouse keys of the setting you chose. Some desktops take Alt+drag for moving windows; if Alt+drag moves the window instead of the view, use the middle button or change that desktop setting.',
            'To move through the room like a visitor, press Walk or Fly under Tools. Walk keeps you at eye height above the floor: the mouse looks and W A S D move on the level. Fly is free: W goes where you look and Q / E go down and up (Shift+` starts Fly too, as in Blender). Tab switches between the two while you move. In the Studio the walk builds, Minecraft style: the hotbar shows at the bottom while you walk or fly, 1 to 0 pick a slot, E opens the inventory (Space lifts while flying), a left click places the object where the crosshair aims, a right click removes what you aim at, R turns it, and Ctrl+Z undoes each one. H hides every panel but the crosshair; H again brings them back. Esc stops where you are. The public view page stays walk and fly only. The pressed button shows which one is on.',
            'VIEW | EDIT. At the top of the Studio (on a phone too) one switch says what a pull does. View: every pull turns the view, so nothing can move by accident. Edit: a pull (the left button, or one finger) that starts on the thing you have selected slides it along the floor at its height, and letting go is one step you can undo; a pull anywhere else still turns the view, and Alt with the drag, or the middle button, always moves the view, even over the selected thing. The arrows on the thing stay for exact moves. Adding something from Create switches to Edit, and the new thing comes selected, so your first pull moves it. E switches between View and Edit. Locked things and the walls, floor and rig of a place never move by a pull.',
            'MOUSE IN EDIT. If your hands know Blender, open the Scene window, find Move, and under Mouse in Edit pick Like Blender instead of Pull to move. Then, in Edit only, the left button picks things and never moves them, the middle button turns the view, Shift with the middle button slides it, Ctrl with the middle button and the wheel go forward and back, and without a middle button Alt with the left button does the same. View stays the same with both choices. The choice is kept in this browser, and Pull to move is one click away.',
        ],
        tags: ['studio', 'navigation', 'mouse', 'blender', 'orbit', 'pan', 'zoom', 'keyboard', 'preferences', 'walk', 'fly', 'view', 'edit', 'pull to move'],
        updated: '2026-10-29'
    },
    {
        id: 'studio-keyboard',
        category: 'Editing',
        title: 'The Studio keyboard: Tab, letter keys, Esc',
        summary: 'Tab moves from button to button, Esc closes the window you are in, and the single-letter keys can be turned off.',
        body: [
            'Tab walks the focus through the Studio\u2019s buttons and windows, Shift+Tab goes back, so the Studio can be used without a mouse. Switching between Navigate and Edit is the E key or the Navigate / Edit button.',
            'Esc closes the window the focus is in; with the focus on the scene or the page it closes the window you opened last, one per press. With something selected, the first Esc lets go of the selection, the next one closes the window. Esc also closes Quick Insert and the help, also when the focus is on a tick box inside it. In a text field the first Esc leaves the field; the next one closes.',
            'Single-letter keys (G R S X Y Z T H E A L F B and ?) act on a bare key press. If a stray key changes things, open the help with the ? button, go to Shortcuts and turn off \u201cSingle-letter keys work\u201d. Ctrl, Cmd and Alt shortcuts, Delete, Esc and the number keys 1-9 (cues) keep working. Walk and Fly keep their own keys.',
            'If your hands know Blender, turn on \u201cBlender keys\u201d in the same place: Tab then switches Navigate and Edit again, and does not move the focus. Both choices are kept in this browser on this device only.',
            'The number keys 1-9 fire the cue bound to that digit. A cue changes the real lights, and a laser or wall look where the cue has one. When a cue has a key, the Studio window shows a Keys 1-9 row with a Turn off button (collapsed, a small 1-9 chip does the same). The choice is kept on this device only; the cue buttons still work with the keys off.'
        ],
        tags: ['studio', 'keyboard', 'tab', 'focus', 'escape', 'shortcuts', 'accessibility', 'blender', 'cue keys', 'numbers'],
        updated: '2026-11-12'
    },
    {
        id: 'shelves-and-the-trash',
        category: 'Editing',
        title: 'Shelves, draft/live/archived, and the trash',
        summary: 'A collection is a shelf inside a space; every project is draft, live or archived; and delete now holds for 30 days.',
        body: [
            'A SHELF (a collection) groups work inside a space without the group becoming a place of its own. Before this the only container was the space itself, so an open call\'s entries, a week of a camp or a roster had to become either a whole new space or a flat pile of siblings — one space ended up holding 74 projects. Make one from "+ Shelf" on a space\'s project page, then file a project onto it with the shelf menu at the bottom of its card.',
            'A space with no shelves looks exactly as it always did: one grid, no headings. The moment there is one shelf, the page groups by shelf and whatever is not on one gets a heading of its own — filing something never hides anything else.',
            'Deleting a shelf never deletes the work on it. Its projects come loose in the space and the page tells you how many.',
            'A PROJECT NAME only has to be new inside its own space: twenty spaces can each have a project called \u201cmy scene\u201d. If this space already has one with that name, the form stays open and says so in red; change the name and press Create again. Press Create with no name and the project is called \u201cUntitled\u201d (then \u201cUntitled 2\u201d). Old links to every project keep working.',
            'Every project is DRAFT, LIVE or ARCHIVED. Live is the ordinary answer and the only one that is not stated on the card. Archived projects are hidden until you ask for them by name. (The five projects whose titles began with "[archived]" were converted to the real state, and the word was taken out of their names.)',
            'DELETE NO LONGER MEANS GONE. A deleted project goes to the trash on its space\'s project page for 30 days — the row and every byte stay where they are — and "Bring it back" returns it whole, its document included. Only after 30 days does anything actually remove it.'
        ],
        tags: ['collections', 'shelves', 'archive', 'draft', 'trash', 'delete', 'undo', 'projects'],
        updated: '2026-10-29'
    },
    {
        id: 'shoot-sheet',
        category: 'Spaces & access',
        title: 'The shoot sheet: one link for a film crew',
        summary: 'A shoot day on one page — call times, outfits and a tick per prop — that the whole crew edits through a single link, no accounts.',
        body: [
            'A shoot sheet lives at /shoot/ followed by a long code. The code is the key: whoever has the link can tick a prop as ready, write a note under it ("Ani brings it", "it is in the van"), add a link to where it can be bought or printed, and add a prop that was missing. Nobody signs in, so share the link only with the crew.',
            'Actors are listed in the order they arrive. Each one has a call time, a costume photo, the outfit and the sounds they make, and their props as pictures you tap to tick. "Actor has everything" ticks all of an actor\'s props at once.',
            'Every phone with the sheet open checks for changes every few seconds, so a tick made on one phone shows on the others without reloading. The top corner says Saved or, if the connection drops, that the last change was not saved.',
            'The plan and its photos are written onto the server by whoever runs the shoot (scripts/shoot-sheet-push.mjs), never into this public repository. A sheet only exists for a key the server has been told about; any other code answers "No shoot sheet here."'
        ],
        tags: ['shoot', 'film', 'crew', 'call sheet', 'props', 'checklist', 'share', 'link'],
        updated: '2026-10-07'
    },
    {
        id: 'delete-a-space-and-the-trash',
        category: 'Spaces & access',
        title: 'Delete a space, the Trash, and moving a project',
        summary: 'Deleting a space moves it, with its projects, to the Trash for 30 days; Restore brings it back whole. Permanent and front-room spaces are never deleted.',
        body: [
            'On the Spaces page, Manage on a space card has Delete. It does not delete yet: it opens a box that says what goes — how many projects, how much space on disk, and the orders from visitors if there are any — and that the space goes to the Trash for 30 days. Move to Trash is the only button that does anything.',
            'The Trash button appears on the Spaces page once something is in it. Each row shows how many projects (and orders from visitors, if there are any) went with the space and how many days are left. Restore brings the space back with exactly the projects that went with it; a project you had deleted on its own earlier stays in that project trash. Delete forever… asks twice and is the only way the files go before the 30 days are up.',
            'A space marked permanent is not deleted: the box says so, and an admin can unmark it there first. The front room, the shared global space and a sandbox are never deleted. While a space is in the Trash its name is held, so a new space cannot take it by accident.',
            'A project can move to another space you own: on a project card in Studio, "move to…" lists them. Its link keeps working. A project that is its space\u2019s front door asks first, because moving it leaves that space with no front door. Once moved, the old space\u2019s own address sends visitors on to the project in its new space, until that space is given a new front door. Someone who could not open the project where it went is not sent there: they see the old space as it is.',
            'Not yet carried: a space that is followed from another copy (di follow) does nothing special when it is trashed — the copy that follows simply stops finding it. A delete does not travel to the copies that follow.',
            'Spaces nobody touches. A space that is not permanent and has not been edited for 30 days (a guest sandbox: 7 days) is cleared by the server\u2019s half-hour sweep — and cleared means moved to the Trash, the same as a delete: it can be restored for 30 days. A space that is published, listed publicly, linked from the site, reachable by its own address or domain, or holds a project with saved work or orders from visitors is never cleared: it is kept, and the sweep says so. A guest who comes back to a cleared sandbox inside the 30 days gets it back. Admins see every space due in the next 14 days, and what the sweep will do to each, under Manage → Due for the sweep.',
            'ONE DELETE, TWO DOORS (2026-10-28). Delete in Manage on the Spaces page and Delete in the admin Directory open the same box with the same words. After Move to Trash a notice says the space is in the Trash and for how many days, with Undo for 10 seconds, which brings it back. In Manage, Delete sits last on its own line, apart from Archive (Archive keeps the space whole and only takes it out of the list).',
        ],
        tags: ['delete', 'trash', 'restore', 'space', 'permanent', 'move', 'undo', 'sweep', 'idle'],
        updated: '2026-12-25'
    },
    {
        id: 'your-space-your-word',
        category: 'Spaces & access',
        title: 'Your space, your word: owners and trusted people',
        summary: 'The owner of a space decides it — its contents, its settings, what it publishes — without waiting for an approval. An owner can name trusted people who change the space directly; everyone else proposes, and the owner is told what changed and can undo it.',
        body: [
            'THE OWNER of a space is its steward. Rename it, make it public or private, choose what it publishes, set its address, open or close inscriptions — applied the moment you save, no approval in between. Two things stay with the platform: what KIND of space it is and whether it is PERMANENT, and handing a space to someone else. Those an admin does.',
            'TRUSTED PEOPLE. An owner can name accounts that change the space directly, the way the owner does — a co-author, a group running a workshop room. Add them in Manage; they can reach the space at once. Anyone else who sends work for your space is making a proposal: you see a plain summary of what would change and say yes or no.',
            'EVERY CHANGE HAS AN AUTHOR, AND CAN BE PUT BACK. When someone who is not the owner finishes a run of edits, the owner is told what changed — "+3 images, 1 object removed, title changed" — with an Undo that restores the space to just before. Trust means no gate in the way, not no record.',
            'ONE SPACE, NOT ALL. Being the owner or trusted in one space grants nothing anywhere else. It is not a role; it is a relationship to one place.',
            'WHO CAN SEE IT (2026-10-28). In Manage on a space card, the switch “Anyone with the link can see it” says On or Off, and the line under it says what that means: Off, only you and the people you invite open the space; On, anyone with the link does, without signing in. Turning it On asks first and names the space; turning it Off happens at once. A private project stays members-only inside a public space. The rest of Manage is grouped: Name, Who can see it, Invite people, History and backup, then More (own domain, linked project, card picture, GitHub), Put away (Archive), and Delete last.',
        ],
        tags: ['owner', 'steward', 'trusted', 'permissions', 'approval', 'proposal', 'undo', 'manage', 'space'],
        updated: '2026-10-28'
    },
    {
        id: 'private-projects',
        category: 'Spaces & access',
        title: 'Private work inside a public space',
        summary: 'A single project can be private: only the space’s members see it, while the space itself stays public. No second space needed.',
        body: [
            'A public space used to show everything in it. To keep one thing back — source photographs, a rehearsal take, anything without permission to be public — you had to make a second space for it. Now each project has its own setting: public (as visible as its space) or private (members only).',
            'MAKE ONE PRIVATE. In Studio, open the space’s project list (/<space>/studio). On each card, the owner of the space — or an admin — has a third control beside the shelf and the state: public or private (members only). A private card carries a small lock and the word private.',
            'WHAT A VISITOR SEES. Nothing. A private project is left out of the space’s contents and project lists, its link answers “not found” exactly as a project that never existed would, its pictures and files do not load, a link preview shows the space instead, and a space saved to a file by a visitor leaves it — and every picture only it uses — out.',
            'WHO IS A MEMBER. Anyone who could open the space if the space itself were private: the owner, admins, people and keys the space is shared with. Everyone else is a visitor.',
            'THE FRONT DOOR STAYS PUBLIC. The project a space opens on cannot be private — publish another one first. Both directions are refused with a sentence that says so.',
            'IT TRAVELS. Copying a project between this copy of di.iiii and another (tier-sync, project-pull, a saved file) keeps it private. A copy never makes something public that was private.'
        ],
        tags: ['private', 'public', 'visibility', 'members', 'projects', 'space', 'lock', 'consent', 'visitors'],
        updated: '2026-09-29'
    },
    {
        id: 'picture-operators-and-the-desk',
        category: 'Editing',
        title: 'Picture operators, and one desk across machines',
        summary: 'Image operators you wire like TouchDesigner, a Desk that shows every linked machine and its cameras and screens, and Runs on — which machine computes each operator.',
        body: [
            'PICTURE OPERATORS are nodes in the pictures family: Camera In, Difference, Level, Blur, Edge, Feedback, Blend, Analyze and Picture Out. Wire a Picture output into an In; every card shows its live picture under its ports, and a setting changes the picture as you drag it. They run on the graphics card, so an old laptop driving a projector keeps up.',
            'ANALYZE turns a picture into numbers — brightness, how much of it is lit, and the centre of what is lit — which any number node can use: a light, a sound, a timer.',
            'PICTURE OUT is what a screen shows. On a projection map, set a surface\'s source to Pictures and choose a Picture Out; the output page runs the same operators. A projector page with nothing mapped shows its own machine\'s Picture Out whole.',
            'ONE DESK ACROSS MACHINES. Two di.iiii installs linked with `di invite` / `di follow` share a space. Place a DESK node: it lists every machine that has a page of that space open, with its cameras, microphones, speakers and screens. "+ Camera In" and "+ Picture Out" place the operator already set to that machine and device.',
            'EVERYTHING EACH MACHINE HAS. On a di.iiii installed on your own computer, the Desk also lists what only the computer itself can see: every screen plugged in (by the monitor\'s own name — a TV shows as the TV), capture cards, the graphics card, MIDI in and out, keyboards, mice and touchpads, USB devices and the clipboard. These are the things one machine can share with another: which machine makes the visuals, which screens show them, which keyboard and controllers drive them. A camera the computer lists gets its "+ Camera In" once a page on that machine has been allowed a camera. A di.iiii on the internet lists none of this — it is not where you are — and a visitor to a space you share never sees what is plugged into your machines. Picture Out sits once per machine, on its Screens heading.',
            'RUNS ON is the first setting of every picture operator. "Where the page is open" means every machine runs its own copy — your webcam in your browser, the kiosk\'s on the kiosk. Choose a machine and only that machine computes it. A wire between operators on two machines carries the picture across the network by itself (browser to browser, no internet needed on one network); cards of operators computed elsewhere show small previews, and Analyze numbers travel both ways.',
            'A machine takes part while a di.iiii page of the space is open on it. Close the editor on the PC and whatever runs on the PC stops; set everything to the machine with the projector and the wall no longer needs the PC at all.',
            'WHICH PAGE ANSWERS. A camera that runs on another machine is opened by a page on THAT machine that has the same project open — a projector page showing a different project cannot send it. Open Nodes from your own machine\'s di (localhost), not from the other machine\'s address: a page over plain http from another machine cannot open any camera, and the Camera In card then says so instead of staying black. A browser that opens another machine\'s di by its address is a VISITOR there: the Desk says so, it lists none of that machine\'s devices, and that machine\'s operators reach it as pictures.',
            'WHEN BOTH CHANGE THE SAME THING. Edits to different things always reach both machines. If two people change the same thing at the same moment — both move one box — both machines settle on the HOST\'s version (the install that ran `di invite`), and the other change is undone; a restore point is kept first. A follow also remembers where it was, so a restart picks up without sending old edits again.',
            'THE SPACE\'S OWN SETTINGS come from the host: its name, whether it is public, and which project is its front door. A host that keeps the space private makes your copy private; a public host never makes a copy you kept private public — `di follows` says so. A project only you hold is copied whole to the host the first time the two are compared. To give an existing follow a new key, run `di follow` again with `--key -` — it takes effect while di runs. Run again without `--key` from the same address, it keeps the key it has (and says so); from a different address without `--key`, it refuses and changes nothing. To answer a refusal on a space you already follow, `di follow <space> --take-mine` (or `--take-host`) is enough — it uses that follow\'s address and key.',
            'FILES TRAVEL WITH THE FOLLOW. A video, picture or model added to a project on one machine is copied to the other, either way round, while edits keep flowing — `di follows` says how many files are still coming and names any that could not be carried. If the other machine stops answering, its files wait for it as one: the log says so once, and once more when it answers again; meanwhile di asks it one small question at growing intervals, at most every five minutes, and downloads nothing, and the files cross on its first answer. After a restart it checks again what the project lists against what the other machine holds, and carries what is missing; `di follows` says how many files are still coming, out of how many are listed. Two things do not travel yet: files placed straight into the room itself rather than into a project, and older files added before files were named by their content (add those again and they go).',
            'TWO di.iiii ON ONE MACHINE, ONE DATA FOLDER. When the installed di and a second server (a dev stack) open the same data folder, only one of them carries the follows and the machine links; the other says which one (`di follows` names its pid and port) and takes over by itself within seconds if that one stops. Edits through either server to the same project are kept in order — the slower one is told to retry, never given an error.',
            'SEND OUT puts a picture on the network so OTHER programs can use it — Resolume, OBS, a media server, somebody else\'s rig, or a machine that cannot run the patch. End a chain in a Send Out, give it a name, and that name appears as a source on the local network for anything that speaks NDI to pick up. No name means it sends nothing, which is the default. Between two linked di.iiii machines you do not need this at all: the patch itself travels and the wall draws it natively, at better quality than any encoding. It needs the NDI runtime installed on the machine that sends — di.iiii never ships it, and the operator says so plainly when it is missing. NDI\u00ae is a registered trademark of Vizrt NDI AB.',
            'A NETWORK CAN START WITHOUT A CAMERA. Five generators need no picture wired in at all: CLOUDS is soft animated noise (Scale, Speed, Detail, Contrast, and a Colour switch — off is grey); GRADIENT is a two-colour blend, straight across, up, out from the centre, or swept around it, with an Offset a hand or a script can slide; SHAPE is one soft-edged Circle, Ring, Bar or Grid of dots with its own Spin. TINT maps a picture\'s brightness between a dark colour and a bright one — its own default is black to deep amber, the duotone that keeps a wall warm. REFRAME scales, rotates and moves a picture around its own centre, and wired into a loop with Feedback it is what turns a still Gradient into a tunnel. Every one of them opens dark and warm, never white, with nothing to tune.',
        ],
        tags: ['operators', 'touchdesigner', 'tops', 'camera', 'projector', 'desk', 'machines', 'devices', 'follow', 'webrtc', 'usb', 'midi', 'gpu', 'keyboard', 'capture card', 'analyze', 'generators', 'noise', 'gradient', 'tint', 'shape', 'clock', 'send', 'ndi', 'resolume', 'obs'],
        updated: '2026-12-04'
    },
    {
        id: 'link-a-machine',
        category: 'Spaces & access',
        title: 'Link a machine with four words, and the sync light',
        summary: 'Two di.iiii installs share a space without a terminal: one makes four words, the other types them. A light in the space\'s bar says whether the two are in step.',
        body: [
            'INVITE A MACHINE. On the machine that has the space, open the space\'s card on the home page, press Manage, then Invite a machine. It shows four words — like AMBER · DESK · NINE · RIVER — and the address to type with them. The words work for 10 minutes, for that one space, and once. Revoke this code ends them sooner. A new code replaces an unused one.',
            'JOIN. On the other machine press Join at the top of its home page, type the address and the four words, and press Find. It shows what it found — the machine, the space, how many projects — before anything is used. Join then copies the space there and keeps it in step, the same as di follow. If a space with that name is already on this machine, nothing is merged until you say so.',
            'The two machines still have to reach each other: the same network, or Tailscale. If the host only answers on itself, the code says so instead of showing an address that cannot work — start it with di up --lan.',
            'THE LIGHT. Once a space is followed — or followed by someone — a small light appears in its bar: SYNCED · SHOW-LAPTOP · 0.1 S means the other machine answered, nothing is waiting, and 0.1 S is how long it took. show-laptop NOT ANSWERING · 2 MIN means it has been quiet for two minutes; edits made here wait and cross when it is back. It never says SYNCED while a file is still on its way — it says how many files are coming — and never while a file could not be fetched. The machine that hosts the space cannot see the other\'s files, so its light says SHARED · NAME · LIVE.',
            'Press the light for the details: which machine, live or not and when the last edit crossed, files still coming, and clashes today — the times both machines changed the same thing at the same moment and the host\'s version was kept. Stop following ends the carrying; the space and everything in it stays where it is.',
            'ONLY YOU SEE IT. The light and these buttons are for the space\'s owner or an admin — and, on an install with no sign-in, only for the person at that machine. A visitor sees no light and nothing about who else holds the space. The four words are not kept anywhere; the machine only remembers a scrambled form to check them against, and the long key they stand for is made at the moment they are used.'
        ],
        tags: ['sync', 'follow', 'invite', 'join', 'machines', 'light', 'code', 'four words', 'share', 'tailscale'],
        updated: '2026-10-01'
    },
    {
        id: 'follow-by-name',
        category: 'Spaces & access',
        title: 'Follow by name',
        summary: 'Follow a space from another install by its name, like show-laptop-k7q2, with no address to type. It works on one wifi even with the internet cut.',
        body: [
            'THE NAME. Each install has a name — a label like show-laptop-k7q2 (see di status). Type the label, nothing else: di follow show --from show-laptop-k7q2 --key dii_sync_… The command finds the other install itself.',
            'HOW IT FINDS IT. First it listens for two seconds for the other install announcing itself on this wifi (the other install has to be sharing: di share). If nothing is heard it asks the name\'s address in DNS, and last it tries the address that worked the time before. di follows shows which one found it: the beacon, DNS or its last address.',
            'WHY IT IS SAFE. An announcement is only a hint. Every request goes to the address it found but still asks for the name show-laptop-k7q2, and checks the certificate for that name; a machine that is not that install cannot show it, so it is refused.',
            'WHEN THE OTHER INSTALL MOVES. If it gets a new address (a new wifi, a new router lease) the follow looks for it again by itself and goes on from where it was. Nothing to retype.',
            'Joining with four words accepts the name in place of the address too. Following from far away, across the internet, still goes through the dev server, or an address you give with --at.'
        ],
        tags: ['follow', 'name', 'label', 'share', 'wifi', 'offline', 'beacon', 'sync', 'install'],
        updated: '2026-10-28'
    },
    {
        id: 'install-network-name',
        category: 'Spaces & access',
        title: 'Your install\'s network name',
        summary: 'After di login, one command gives this install a name other machines can use, and a certificate of its own for it that renews itself.',
        body: [
            'CLAIM IT. This needs a di newer than 0.4.3 (di --version shows yours); the released 0.4.3 has neither di login nor di name. Sign in once with di login, then type di name. The install asks the name broker for a label made of your handle and four letters, like show-laptop-k7q2, and keeps its name under l.diiii.xyz. An account holds up to three names.',
            'ITS OWN CERTIFICATE. The same command then asks Let\'s Encrypt for a certificate for the name and everything under it. The key is made on this machine and never leaves it; the broker only writes the one proof record Let\'s Encrypt asks for. Everything lives in the .di/name folder in your home folder, and nothing there touches the certificate di up serves today.',
            'IT LOOKS AFTER ITSELF. A certificate lasts 90 days. di up checks it when it starts, and the daily update check does too; below 30 days left it renews. A failed renewal leaves the old certificate and writes one line to .di/logs/name.log. Your own address, http://diiii.localhost/, is never touched.',
            'SEE IT. di status ends with one line: the name and the date the certificate runs until, or "none — run di name". di name --status says the same without asking anyone; di name --renew renews now if it is due; di name --forget removes the local files (the broker keeps the label until it is revoked).',
            'NOT YET: the name does not carry a space to another machine by itself. Sharing and following by name come next.'
        ],
        tags: ['name', 'network name', 'certificate', 'tls', 'https', 'label', 'di name', 'broker', 'renew', 'letsencrypt'],
        updated: '2026-11-10'
    },
    {
        id: 'chat-in-the-terminal',
        category: 'Spaces & access',
        title: 'The chat in the terminal',
        summary: 'di chat opens a chat in di\'s look, in any terminal, with the models that run on your own machine.',
        body: [
            'OPEN IT. Type di chat in the folder you want to talk about. The first time it fetches the chat program, OpenCode, into di\'s own folder (about 260 MB); after that it opens at once.',
            'THE MODELS OF THIS MACHINE. di looks for what already answers here: its own keeper, llama.cpp, Ollama, LM Studio. When nothing answers it offers the keeper\'s small model (0.9 GB), which then works without internet and without an account. Press n to leave it; the chat then opens with OpenCode\'s free models, online.',
            'HELPER AND BUILD. A small model gets the Helper: short answers, it reads your files and changes nothing. The tab key goes to Build, which can write files and run commands, and back.',
            'THE ROW UNDER THE PROMPT says which agent is on and how full the model\'s memory is. Lines that start with a mark are coloured: !! needs you, ?? a question, ++ done, .. running, -> an idea, == a summary, -- a limit.',
            'IT KEEPS TO ITSELF. Settings, talks and logins stay in the .di/chat folder in your home folder. An OpenCode you already have is neither read nor changed.'
        ],
        tags: ['chat', 'terminal', 'di chat', 'diiii', 'opencode', 'keeper', 'local model', 'ollama', 'offline'],
        updated: '2027-01-02'
    },
    {
        id: 'phone-tools-and-wifi-debugging',
        category: 'Spaces & access',
        title: 'di.stro on an Android phone: its tools and Wi-Fi debugging',
        summary: 'The iiii app brings its command line tools by itself, and keeps Android\'s own Wi-Fi debugging on when you ask it to.',
        body: [
            'THE TOOLS COME BY THEMSELVES. In the app, di.stro is the command line. On Wi-Fi it fetches two chats: type diiii for di\'s own chat, with the model that runs on the phone, or claude for Claude Code, which asks you to sign in once. The greeting says what is still on the way.',
            'WI-FI DEBUGGING, ONCE. In Android\'s Settings turn on Developer options. Put Settings beside the iiii app on the screen, open Wireless debugging and choose Pair device with pairing code. It shows a port and a code; type them in di.stro: phone pair PORT CODE. From then on phone opens the phone\'s own shell, with no other app and no cable.',
            'AFTER THAT the app switches Wi-Fi debugging on again after each new connection and each restart. Android itself asks once for each Wi-Fi whether you allow it there.',
            'SEE IT, END IT. phone debug says how it stands. phone debug off ends it, and the app leaves the setting alone from then on.'
        ],
        tags: ['android', 'phone', 'app', 'di.stro', 'wifi debugging', 'adb', 'developer', 'claude', 'diiii'],
        updated: '2027-01-02'
    },
    {
        id: 'vj-deck-and-clip-in',
        category: 'Editing',
        title: 'The VJ deck, and Clip In',
        summary: 'Play footage live in Nodes: a Resolume-style grid of clips in layers, with opacity and blend per layer, that outputs one picture you can wire anywhere.',
        body: [
            'CLIP IN plays a video from the project\'s files as a picture — the same files a Video node uses. Its settings are Speed, Play (Loop, Bounce or Once), In and Out (where in the clip it starts and stops, 0 to 1) and Playing. Wire its Picture into any picture operator.',
            'THE VJ DECK is one node with a grid: rows are layers, columns are slots. Tap an empty slot to fill it — with a video from the project (or upload one there), or with In 1 to In 4, whatever picture is wired into the deck\'s inputs. Tap a filled slot to play it; tap it again to restart it. A column number plays that whole column at once. The top row is the top layer.',
            'EACH LAYER has a blend (Mix, Add, Screen, Multiply, Difference), an opacity slider and Clear. MASTER fades the whole deck. The deck\'s Picture output is the mix — wire it to Picture Out for a screen or a projection surface, into Blur or Feedback first, or into another deck. Its card and its OUT show the mix live.',
            'ON THE STAGE SCREEN: in Projection, pick a surface, set its Source to Pictures and choose "VJ Deck — name" under Picture Out or VJ Deck. The output page then shows the deck\'s mix live and follows every fader and clip you change in Perform. A deck with no clip playing is black. A camera used by a deck and by a surface on the same page is opened once.',
            'SETTINGS for the selected clip (speed, play mode, in and out) open from the line under the grid, never from the tap itself, so a phone can play clip after clip without closing anything.',
            'DRAG TO MOVE: drag a filled slot onto any other slot of the grid. An empty slot takes the clip, a filled one swaps places with it; a clip that is playing keeps playing in its new slot (on another layer too). A plain tap still previews and plays.',
            'THE THREE PANELS ARE LISTS. SOURCES is always open: one line per wired input, camera and video of the project, with a small kind label, and an Upload video line at the top. Drag a line onto any slot, or tap a slot first and then a line. CLIP and EFFECTS read the same way: name on the left, control on the right, one row height; each effect is one row that opens to its sliders, and + Add effect lists the effect names.',
            'EVERY FILLED SLOT SHOWS A STILL of its clip, a frame from a little way into it, so the grid reads at a glance; the playing slot shows the live picture over it.',
            'THE TEMPO is the show\'s one clock. On your own machine, when the Light page is open, the lights keep the tempo and the deck follows it ("follows Light" beside the BPM); Tap on the deck sets it for both. With no Light page open the deck keeps its own. Reset puts it back to 120 with the beat on that instant. A double click is no longer read as a 300 bpm tap.',
            'EFFECTS: the EFFECTS panel (beside Sources and Clip) holds a stack of up to eight effects for one layer, or for the MASTER (switch LAYER | MASTER). Add Level, Tint, Blur, Edge, Feedback, Reframe, Freeze (holds the frame that was on screen when you switch it on), Silhouette (the bright or dark figure as one flat colour, the rest a second colour; black behind it plus an Add or Screen layer blend lets the layer below show), Line art (thin one-colour contour lines), Glitch (blocks shoved sideways, RGB split, scanlines), Pixelate (mosaic, posterize, grey), Displace (moves pixels by the picture itself, moving noise or a second input), Colour shift (hue, saturation, value), Mirror (flip X or Y, fold left, right, top, bottom or all four ways), Key (chroma or luma key to black, so an Add, Screen or Lighten layer blend lets what is below show), Grade (maps brightness through shadows, mids and highlights colours), Emboss (relief from brightness) or Glow (bright parts bloom); layer blends also include Subtract, Lighten, Darken and Overlay; each has On, a Mix slider (dry / wet) and its main sliders, and can move up, down or be removed. A layer\'s effects run on its clip before the blend; the master\'s run after the last layer, before Master. An effect that is off costs nothing. On the Xone:K2, pots 9 to 12 drive the first effect of the selected stack: mix and its first three sliders; MIDI Learn binds any effect slider.',
            'STOP, DESELECT, PREVIEW: tap the clip that is playing and its layer stops. Esc (outside a field) clears the selection, and so does a click on the empty grid. PREVIEW ONLY (top bar) makes a tap only select: the clip shows in PREVIEW and the output does not change until you press TAKE or Enter; MIDI always goes live. S, M and L set the size of the two monitors (this device remembers it) and Hide preview gives the grid the full width.',
            'NOT YET: effects on a single clip, and clips do not sync to the beat.',
            'IN PERFORM: Blackout always lifts: a press while it is on brings the deck picture back, even when a light or laser desk did not answer (a desk that never went dark is dropped; one that is dark and did not lift is named and retried). Surface settings now offers the VJ Deck as a source, like Projection. The deck\'s Sources list is one compact line per source, and the bottom panels no longer draw over the clip grid in a small window.'
        ],
        tags: ['vj', 'deck', 'effects', 'effect', 'fx', 'tint', 'blur', 'resolume', 'clip', 'clips', 'footage', 'video', 'layers', 'blend', 'opacity', 'perform', 'live', 'pictures', 'bpm', 'tempo', 'tap'],
        updated: '2026-11-11'
    },
    {
        id: 'perform',
        category: 'Editing',
        title: 'Perform: only the windows the show needs',
        summary: 'Run the show with just the VJ deck, the wall and the lights on screen. Presets for each job, kept on your device or given to the show, one tap from Nodes.',
        body: [
            'PERFORM opens a project with the patch put away: only the windows a job needs, on the same project that Nodes, Studio and Projection edit. Its address is /{space}/perform/{project}, and ?preset= in the address opens one preset, so a phone or a guest can be sent exactly that.',
            'THE WAY IN from a project: Desk | Perform at the right of the bar, on Projection, Studio and Nodes. Desk takes you back where you came from. A project with nothing in it yet shows no switch, as it shows no Nodes.',
            'A PRESET is which windows are open and where they stand, on a desk and on a phone. Seven come built in: VJ (the deck, its picture, the clock, master and blackout), Wall (surfaces, cues, the wall, what goes out, the machines), Light, Caller, Unattended, Guest and Remote. VJ and Wall work in full. The others open every window they can, and a dim window says which ones are coming next and what they will be.',
            'MOVE, RESIZE, CLOSE any window; + window brings one back, and Nodes, the whole patch, is the last line of that list. The preset name says "changed" until you keep it: SAVE AS MINE keeps it on this device (a phone keeps its own), SAVE TO THE SHOW gives it to everyone following the space, and it travels in the project\'s .diiii file. COPY LINK copies the address of the open preset; one of yours has to be given to the show first.',
            'ONE CLOCK: the Clock window shows the tempo and the beat. On your own machine the Light page leads when it is open, and the deck follows; Follow Light lets one device keep its own tempo. MASTER · BLACKOUT fades the deck, and when the Light page is open, the lights too; Blackout takes both dark at once and brings the deck back where it was.',
            'BLOCKS, NOT WINDOWS: Perform tiles its blocks on a 12 by 8 grid (4 by 8 on a phone). Blocks touch along one thin line, and moving or resizing one snaps to the grid. Each block has one header row with its name; the window buttons show when you point at the header (always on touch). Hints live in the tooltip; the Light block lists the desk looks as tiles, and says LIGHT: OTHER SHOW when the open desk runs another space\'s show.',
            'THE OUTPUT BUTTON: in the Out and Wall blocks, OPEN OUTPUT opens the projector page and says OPEN while it is; the same button closes it, and a window you close by hand reads CLOSED within a second. After a reload of Perform it finds an output that is still open. SETTINGS beside it: which screen the window opens on (Chromium lists your screens after you allow "manage windows on all your displays"; another browser says it cannot place a window and opens it where it likes), FULL SCREEN ON OPEN (a browser allows full screen only after one click in the output window), and the picture size, with MATCH THE SCREEN setting the output and every surface to that screen\'s size. All of it is kept in the project, not in the browser. One output per project for now.',
            'RIGHT-CLICK a block\'s header, or the empty desk, for the same menu Nodes uses: Maximize or Restore, Minimize, Hide, Add window (the list), Arrange all, Save as mine, Save to the show. KEYS (never while you type in a field, never the 1 to 9 cue keys): M maximizes or restores the front block, Shift+A arranges all blocks edge to edge with no overlap, / opens the Add window list, Ctrl+` walks to the next block (Shift to go back), Esc hides a block you added by hand (a preset\'s own blocks never close on Esc). Drag a header to move a block and an edge or corner to resize it; both snap to the grid.',
            'GETTING A WINDOW BACK: the WINDOWS button beside "+ window" in Perform lists every window with a tick when it is open; click one to hide or show it, and RESET LAYOUT puts the preset back as it opened. In Nodes the WINDOWS button sits in the bar next to Desk | Perform: it lists every window of the level, a click shows a hidden one and brings it to the middle of the screen, and SHOW ALL WINDOWS brings every hidden one back (Ctrl+K still works too). If a preset has no VJ deck but the project has one, Perform says so and offers OPEN VJ DECK. Tools and Wiki keep your last project in their bar.',
        ],
        tags: ['perform', 'show', 'vj', 'deck', 'wall', 'projection', 'cues', 'presets', 'preset', 'clock', 'tempo', 'bpm', 'blackout', 'master', 'phone', 'link', 'grid', 'light'],
        updated: '2026-11-10'
    },
    {
        id: 'sound-in-a-room',
        category: 'Spaces & access',
        title: 'Sound in a room, and the switch that starts off',
        summary: 'A room with sound in it stays silent until a visitor asks. The switch is in the room, and a space card never makes a noise.',
        body: [
            'A room can hold sound — an AUDIO object always makes noise, and a VIDEO does when its author turns its sound on. Until 2026-09-10 both simply started playing the moment the room resolved, which meant the Spaces page — where every card is a live room in miniature — could have several soundtracks going at once from a page that looks like a list of pictures.',
            'Now sound is something a visitor asks for. A room you open is silent, and if there is anything to hear it carries a SOUND OFF button beside Walk / Fly. Press it and the room plays; the answer is remembered on that machine, so you are only asked once.',
            'The button is only there when the room actually holds a sound. A switch on a silent room would promise something that is not there.',
            'A space card, a map source and a projection source never make a noise and have no button — they are pictures of a room, not the room.',
            'Nothing changes for the author: inside Studio and inside Nodes a sound plays as it always did, because someone placing a sound has to be able to hear it.'
        ],
        tags: ['sound', 'audio', 'video', 'mute', 'spaces', 'rooms', 'visitor'],
        updated: '2026-09-10'
    },
    {
        id: 'click-an-object-to-open-its-link',
        category: 'Editing',
        title: 'Click an object to open its link',
        summary: 'Any picture, shape, text or model in a room can lead somewhere: another room here, or another site in a new tab.',
        body: [
            'Select the object in Studio and open its Link section, at the bottom of the inspector. Switch on Open on click and give it an Address. Label is optional: it is what the visitor reads when they point at the object.',
            {
                list: [
                    'An address that starts with / is a place on this di.iiii, such as /main or /main/deck. A visitor who clicks goes there the way a door takes them, with no black screen in between.',
                    'An https:// address on another site opens in a new tab, so the room stays open behind it.',
                    'Anything else does nothing. javascript: and data: addresses are removed when you type them, and a bare word such as deck is not an address.'
                ]
            },
            'In the room, pointing at a linked object turns the cursor into a hand and shows a small plate over it with the label, or with the site or path when there is no label. On a phone the plate shows while your finger is on the object, and a tap opens it.',
            'Dragging to look around never opens a link. Only a click where the pointer barely moves counts, the same rule Studio uses when you select something.',
            'In the Studio editor a click still selects the object, so you can go on moving it. The link only works in the room a visitor sees. Doors, lights and groups have no Link section: a door already has its own click.'
        ],
        tags: ['link', 'click', 'url', 'hyperlink', 'gallery', 'inspector', 'visitor'],
        updated: '2026-09-24'
    },
    {
        id: 'the-surface-bar',
        category: 'Getting started',
        title: 'The bar: where you are, and the way out',
        summary: 'Every surface carries the same strip — Spaces, Studio, Nodes, Projection, Tools, Light, Wiki — says which space and project you are in, and takes the project with you.',
        body: [
            'Every surface in di.iiii carries one bar along the top. On the left is the di.iiii wordmark, which always leads to Spaces; when the surface belongs to a space, the name of that space, which leads to it; and when it is one project, that project\'s title, which opens it in Studio. The space\'s name is the same word on every page of the space and whichever address you typed: the name you gave it with Rename, or the space\'s address when nobody has named it. di.iiii\'s own space is a space like any other: it is named Home, so there the bar says di.iiii · Home. On the right are the destinations, always in the same order: Spaces, Studio, Nodes, Projection, Tools, Light, Wiki. Projection is there only inside a project, because it has no page of its own — it is always one project\'s wall. The one you are on is stated in cyan and is not a link.',
            'Inside a project the bar grows with the project. A new project shows Spaces, Studio, Tools and Wiki; Nodes arrives when the room holds its first thing, Projection when the project has its first node or wire, Light when a lamp stands in the room — each in its own place in the order, with no reload. Outside a project — /tools, the wiki, a space\'s pages — every name is always there. The tool you are standing in is never taken off, nothing hides while a project is still loading, and “⚒ All tools” in Studio brings every name back on every project. Studio’s own Nodes and Projection buttons, on a computer and on a phone, follow the same rule: they appear when the bar’s name does.',
            'When the window is too narrow for every name — a phone, mostly — the bar shows the names that fit, in their usual order, and puts the rest under More at its right end. Tap More for the others, one under another; tap anywhere else or press Escape to close it. If the surface you are on is one of them, More is lit instead. On a wide screen every name fits and there is no More.',
            'Standing inside a space, Studio and Nodes mean THAT space\'s studio and node canvas, not the general hub — so moving between the ways of working never loses the space you were in.',
            'Standing inside a project — in Studio, on its node canvas, or on its Projection page — Studio, Nodes and Projection open THAT project. The bar reads di.iiii · space · project in all three, so you can go from the room to its nodes to its wall and back without passing through a list.',
            'Outside a project, Light is always listed. On a di.iiii running on your own machine it opens the lighting desk, and from inside a project the link carries the space and the project with it. Anywhere else it opens a page that says where the desk lives, with the way to run di.iiii on your own machine — the desk talks to fixtures on the local network, and a server on the internet is not in that room. The lighting desk itself keeps its own denser, squarer look — it is read at arm\'s length in a dark booth — and carries a di.iiii link home.',
            'The bar hides itself in a presentation: an embedded window, a preview thumbnail, a headset, Studio with its UI hidden (H), the node canvas with its toolbar hidden or opened full-screen onto its room, and the projector pages at /out are showing the work, not the tool.',
            'Add ?embed=1 to any address and that is what you get: /tools, the wiki, a space’s contents list, the node canvas, Studio, the Projection page and a published room all drop the bar, because the page you have put them inside already carries the way out. The flag hides that navigation and nothing else — you are signed in exactly as you would be in a tab, edits save the same, and nothing is held back from a window that a tab would be given.',
            'The writing is made to be read. The house text sizes start at 12 px; parts of Studio and the tools still set their own smaller sizes and are moving onto them. Labels are written in normal letters, not in spaced capitals; capitals stay only for the di.iiii name and for big signs. A link inside a sentence is underlined, so it never depends on its colour alone, and the house grey text is bright enough to read on the black ground (4.5 to 1). On a touch screen the bar and its links are 44 px.',
        ],
        tags: ['navigation', 'bar', 'surfaces', 'ui', 'light', 'studio', 'raw', 'nodes', 'projection', 'project', 'embed', 'iframe', 'text size', 'contrast', 'links'],
        updated: '2026-10-28'
    },
    {
        id: 'layers-one-at-a-time',
        category: 'Getting started',
        title: 'A project grows one layer at a time',
        summary: 'A new project opens with only what you need to place the first thing; each tool arrives when the project reaches it. “⚒ All tools” shows everything at once.',
        body: [
            'A project is built in layers, each inside the one before: the space holds projects; a project holds things in its room; things can be wired (Nodes); the wiring can reach a wall (Projection); lamps in the room can be joined to real fixtures (Light). Each tool appears when the layer before it holds something — the practice designers call progressive disclosure: the few things first, the rest when they are needed.',
            'A new project in Studio shows the bar, the room, the Create window and one hint: “Add something”. Place one thing and everything returns at once — the toolbar, the Objects, Scene, Share and Code windows, Google Drive and Commons, the Files list, and your own window layout exactly as you left it. On a phone it is the Create tab alone until the first thing, then the full bottom bar.',
            'Nothing about this is stored. It is read from what the project holds every time it opens, so the same project opens the same way on every device. Taking the last thing away does not take the tools away while you are working; the next time the project opens it reads what is there.',
            'Every project card in a space\'s project list says what it holds in one line — “3 things · 2 wires · 1 surface · 1 lamp”, or “empty” — and every space card on /spaces says how many projects it holds and how many are published, for the spaces you can enter.',
            'A project opens as what it is. A project with things in its scene opens that scene; a code page opens as code; a project with neither opens its plain project view — its name, and a way to start if you can edit it. A new project made in Studio lands on that view, not in the 3D editor, and a new space with no project opens an empty-space page, not the editor.',
            'Want everything from the start? Press “⚒ All tools” in Studio\'s toolbar: every window on every new project, and every name on the bar. “◱ Simple” goes back. The choice is kept in that browser. The Open Jam keeps its own simple mode and its own switch.'
        ],
        tags: ['layers', 'first steps', 'studio', 'bar', 'all tools', 'new project', 'projects', 'spaces'],
        updated: '2026-10-28'
    },
    {
        id: 'spaces-map-view',
        category: 'Spaces & access',
        title: 'Grid, List or Map: three ways to see your spaces, and how to arrange them',
        summary: 'The Spaces page has a Grid/List/Map toggle, plus Arrange and filter chips that decide the order and which spaces are shown.',
        body: [
            'The Spaces page (/studio) has a Grid / List / Map toggle next to the page title whenever you have at least one space. Grid is the card shelves; List is one dense row per space — name, what opens in it, its state, and Open/Live — which stays readable when you have twenty of them; Map draws every space as a point you can orbit around and zoom into.',
            'Under the title, once you have more than three spaces: Arrange orders them by Recent (what has something to show, then last touched), by Name, or by State. The chips beside it show only the spaces in one state, and each carries its count: Open to anyone (public, with something published), Only you (private — a visitor meets a login wall), and Needs a door (public, but nothing is published in it, so a visitor walks into an empty room).',
            'In Map view each space is one star: its SIZE is how much is in it, its colour is who can open it (the legend names all five), and the glow breathes on a space that is live. The view opens framed on the whole estate — it works out how far back to stand from the spaces you actually have and the shape of your window, so nothing is cropped on a phone or on a wide screen.',
            'Click a space in Map view to open a side panel for it — rename, copy the live link, make public/private, delete, and manage its projects — the same actions as the grid, just reached from the map. Clicking the satellite projects around a selected space lets you rename them or set one live. Which space is "Main" (marked with a badge here and on the grid) is set in the admin console → Spaces and users only.',
            'Your view, your arrangement and your filter are each remembered on this device for next time.',
            'A space goes by one name everywhere: its card, its row in the list, its star on the map, the heading on the page that lists what it holds, and the browser tab. The name is the space’s own — the one you set with Rename. What the space opens on is called by its own title only once you are inside it. So a visitor’s card says the name once and nothing more about the project behind the door. Your own cards add an “Opens on:” line only when the project that opens has a different title from the space, which is the one fact worth checking at a glance; the List view’s “what opens” column follows the same rule, and says “the space itself” otherwise.'
        ],
        tags: ['spaces', 'map', 'list', 'arrange', 'filter', 'constellation', 'ui', 'name', 'title', 'project line'],
        updated: '2026-09-15'
    },
    {
        id: 'guest-and-sandbox-modes',
        category: 'Spaces & access',
        title: 'The Open Space, your sandbox & guest mode',
        summary: 'Everyone shares one communal Open Space, and every visitor — guest or account — gets exactly one private sandbox.',
        body: [
            'The landing page’s “Step inside” button walks you into the scene behind the page: it makes nothing and asks for no sign-in. Your own private sandbox is on the Spaces page, and it comes into existence when you enter it — no account needed. What you make there is kept in the space, where Studio and Nodes sit side by side and “View live” hands out the address. On the standing copy of the landing page (/di-iiii/landing), “Step inside” opens the Spaces page instead. The shared Open Space itself lives at /open.',
            'There are three kinds of places, and everyone gets the first two without an account:',
            { list: [
                'The Open Space — one shared space where every visitor can build, together, live. It is always there and survives cleanup; an admin can restore it from a daily snapshot if it gets trashed.',
                'Your sandbox — exactly one private scratch space per person, the same one every time you return (same browser for guests; account-bound once signed in). It never appears in anyone else’s directory, admins included.',
                'Your spaces — real named spaces you own and can publish. These need a sign-in.'
            ] },
            'Signed in, the Spaces page (/studio) shows exactly these shelves: Open Space · Your sandbox · Your spaces — so the answer to “where am I, what’s mine” is always the page itself. Admins additionally see guest sandboxes collapsed into one row with a count and a “Sweep expired” action.',
            'Signed out or as a guest, that same page is simply the public spaces: one grid holding every space open to you, all of it visible on arrival, the Open Space one card among the others, the ones with something to show first. Your private sandbox is a single line under the grid rather than a card, since it is a scratch place of your own and not somewhere to visit. Click any public space’s picture to make it interactive right there in its card — walk around, look, without leaving the page — a plain “Open ↗” stays visible if you want the full page; click another picture (or scroll the live one away) and it hands the room back for that one.',
            'A sandbox only comes into existence when you actually enter it — just viewing a published space never creates one. Guest sandboxes are cleaned up after about a week of inactivity. Account sandboxes are yours for good: one untouched for about six months is folded down to a snapshot to keep the system lean, and your next visit restores it exactly as you left it. A sandbox holding Studio projects is never archived.',
            'Guests cannot create their own named spaces — sign in with GitHub, Google or Telegram to get spaces that are yours and stay.',
            'Telegram is the third way in, for anyone who holds no GitHub or Google account: “Continue with Telegram” opens the di.iiii bot, you say /login to it, and the bot sends back a single-use link that expires in ten minutes — tapping it signs you in here, with everything you built as a guest carried onto the new account like any other sign-in.',
            'Opening the Share window as a guest offers the two ways to keep your work: sign in (GitHub / Google) — everything comes with you: your whole sandbox, its projects and its files, moves onto your account automatically — or Export the project as a file you can import into any space later. The sign-in confirmation says when your sandbox came along. Existing account work is never overwritten by a later guest session.',
            'For a live jam — an event, a workshop, a projected wall — share the short link diiii.xyz/open_jam (or turn it into a QR code). It opens the shared Open Jam directly, and a one-line welcome shows first-timers how to add their visual. Anyone who scans can drop in an image, video or 3D model on the spot, no account needed.',
            'There are two ways in, and they are the same jam. diiii.xyz/open_jam/scene puts you inside the scene — you stand in it, walk around, and add things where you are looking; it is the one to put on a flyer or a QR code for a phone. So does the bare diiii.xyz/open, which used to open a different, read-only picture of the same room — the two addresses now always land in the identical live scene. See "Standing in the jam" for what it does.',
            'The Open Jam opens in a simple mode: one Create window with file upload and a few basic shapes — the full editor’s other windows and import options stay out of the way. Tapping an object opens a small Edit window (change your text, pick a colour, or remove it). Anyone who wants the complete toolset can press “⚒ All tools” in the toolbar (and “◱ Simple” switches back); the choice is remembered on that device.',
            'For admins: the admin console → Spaces and users can repoint the communal space (the guest entry), and the Open Space can be restored from its latest daily snapshot if someone wrecks it.',
            'The admin console → Spaces and users also shows the site’s own traffic for the last 30 days under Traffic: page views, sign-ups, the busiest day, the most viewed pages and the sites visitors came from. These are counted here, one per page load, with no cookie and no third party — the same counting the privacy page describes.',
            'Every address now says what it is before any script runs. A search engine, a link preview or a reader that skips JavaScript gets that page’s own title, one-line description, card picture and canonical address (on diiii.xyz) — not the front door’s on every page — and an address nothing answers to is a real “not found” (404) instead of the front page in disguise. The Open Space has one canonical address, diiii.xyz/open; /open_jam and /open_jam/scene still work, and the front page’s Open Space button now hands out /open. diiii.xyz/sitemap.xml is written from the public spaces and their public projects each time it is asked for, so nothing private is ever in it and a new page appears in it the moment it is public.',
            'A room carries its own text for anything that reads instead of looking. A space drawn on a canvas used to be an empty page to a screen reader, a search engine, or a browser whose 3D failed; every published room now also carries its name, its lines and its doors as ordinary links, out of sight but reachable — tab through a room and each door becomes a visible link you can follow without a mouse.',
            'The front door is the landing page, and the scene is behind it: on a wide screen the page is ordinary HTML over the scene, and a phone loads the scene only when you press “Step inside”. Pressing it turns the page’s pieces into objects in that scene while the camera flies in, instead of a new page loading. The scene holds the name, the one line and a door to each featured work, all things you can walk past. ?room=1 opens the scene bare, without the page. That scene is the live project of di.iiii’s own front space, which has its own address, /di-iiii; an old /main link still resolves and heals to /?room=1, so the bare name “main” never stays in the address bar. The addresses inside that space — /main/studio, /main/raw, a project deep-link — keep their names. On a local install, / is your own home, the landing page is at /?tour=1, and /main is not rewritten.',
            'The landing page names three routes, in order of weight: “Step inside” walks into the scene behind the page, “The Spaces” opens the Spaces page, and “Open Space” opens the shared Open Jam. The quiet “Already have spaces? Open your Spaces →” line further down is the return path for people who already have work of their own.',
            'The “Set as main” switch under the admin console → Spaces and users → a space no longer puts its own button on the landing page.'
        ],
        tags: ['guest', 'sandbox', 'open space', 'access', 'jam', 'qr', 'telegram', 'sign in'],
        updated: '2026-10-28'
    },
    {
        id: 'space-history',
        category: 'Spaces & access',
        title: 'History: who changed a space, and undo',
        summary: 'Every change to a space is signed with who made it, and a restore point is kept before it — so any change can be put back.',
        body: [
            'Every change that reaches a space — from Studio, a script, an agent, a phone — is recorded with the name of the account that made it. The name comes from the sign-in the server checked, never from what the sender claims, so it cannot be faked.',
            'A restore point is kept before each change that matters: the first change someone makes after somebody else (or after a pause of about a quarter of an hour), and every time a whole scene or project is replaced, pulled from another copy, or restored. The newest 30 are kept, plus one per day for the last 30 days. The images a restore point names are kept too, so putting one back never brings back broken pictures.',
            'What changed: the top of History lists the last 7 days of changes, newest first — who made them, in which project, and what, in plain words ("ann — The hall: +2 boxes, 1 changed, title changed"). One row is one person\'s working session: a pause of about a quarter of an hour starts a new row. Read it to find the change you want to undo, then use the restore point below it.',
            'To see them: Spaces → your space → Manage → History. Each row says when, and whose change it was taken before. Restore puts the whole space — scene and projects — back to that moment, after asking. What is there at that moment is kept as a restore point of its own, so a restore is undoable too.',
            'Only the space’s owner or an admin can see a space’s history or restore it.',
            'When someone who does not own a space changes it, the studio’s inner bot can be told once per burst of edits — what changed, by whom, with an Undo button. That notice is off unless the server turns it on.',
            'A di.iiii file (.diiii) sent for a space that already exists is a proposal, not an import. The server reads it and writes a plain summary — which projects change, how many items before and after, how many new files, and anything in the space that is newer than the file and would be overwritten. The owner, an admin, or someone trusted in that space can apply it at once; from anyone else it waits for Apply or Reject in the inner bot. Either way a restore point is taken first, the space keeps its own settings (owner, address, public or not), and nothing that is only in the space is deleted. From a terminal: node scripts/space-bundle.mjs propose <file> --tier dev (add --dry-run to see the summary only).',
            'One command does both halves: `npm run send -- <space>` exports the space from the machine you are on and sends it to the rehearsal tier, then prints the two addresses to look at. It applies at once if you are allowed to, and waits for Apply otherwise — who you are is not a flag you pass. `--dry-run` says what would change and writes nothing; the public site refuses unless the owner has said the word.',
            'Replacing work says what it takes away first. Every tool that replaces a project or a scene with another copy — sending a space, opening a file over one with --force, carrying a project between tiers — prints what the replace removes before it writes: how many items, of which kind, and every picture, video, model or sound by name. If any of those would go, it stops, and goes ahead only when you give the exact number back (--accept-loss 76). A wrong or old number stops it again. Other removals are only reported. Look at what it names before you confirm: pictures are never judged unwanted from a sample.',
        ],
        tags: ['history', 'undo', 'restore', 'snapshot', 'author', 'safety', 'proposal', 'bundle', 'send', 'loss'],
        updated: '2026-09-28'
    },
    {
        id: 'jam-surface',
        category: 'Spaces & access',
        title: 'Standing in the jam',
        summary: 'Scan the code and you are inside the scene: walk around, add something where you are looking, and see everyone else who is there.',
        body: [
            'diiii.xyz/open_jam/scene opens the shared Open Jam as a place you are in, rather than as an editor with most of it switched off. You arrive standing at eye height. Drag a thumb across the right of the screen to look around, and the left to walk.',
            'One large ＋ sits at the bottom, in reach of a thumb. Tap it and a sheet comes up led by a photo from your camera or your camera roll and a piece of text, then four shapes — box, sphere, cone, torus — after them. Nothing else: at an event the whole point is that somebody who has never seen di.iiii can put something in before the moment passes, and what they came with — their own picture, their own words — is the first thing their thumb lands on, not the fourth.',
            'What you add lands on the ground about two metres in front of you, where you are looking. That is the real difference from the editor. Everyone who opens the editor starts from the same saved view, so everyone drops their work into the same handful of spots; here, twenty people standing in twenty places make twenty places.',
            'While something is yours, the sheet lets you change it: retype the words if it is text, pick a different colour, push it further away or pull it nearer, or remove it. A chip above the ＋ counts what you added so you can find it again. That list lives on your own device and is a convenience, not a lock — the Open Jam is shared, and anyone in it can still change anything in it, exactly as before.',
            'A line at the top says how many people are here, and each of them stands in the scene as a soft marker on the floor with their name above it, turned whichever way they are facing. Until now everybody in the jam was invisible to everybody else on a phone, because the old marker followed a mouse and a phone has none.',
            'Share, next to the ＋, hands the room to somebody else: on a phone it opens your own share sheet, so a text or a message app is one tap away; everywhere else it copies the plain diiii.xyz/open link to the clipboard. Getting a second person in takes one tap, not spelling out a URL.',
            '“Full editor →” at the top right opens the same jam in Studio with every tool in it. A phone had no way through to that at all before: the switch lived in a toolbar that only appears on a wide screen.',
            'The editor is unchanged and still lives at diiii.xyz/open_jam. The two are the same jam — whatever is made in one shows up in the other, live — so a laptop can be doing the careful work while the phones in the space keep adding.'
        ],
        tags: ['jam', 'open space', 'qr', 'event', 'walk', 'phone', 'presence', 'scene', 'mobile', 'share'],
        updated: '2026-09-14'
    },
    {
        id: 'lighting-desk',
        category: 'Spaces & access',
        title: 'The lighting desk',
        summary: 'di.iiii carries a full lighting desk. Patch your rig, save looks as scenes, run them from a phone — and let a graph play it.',
        body: [
            'A di.iiii running on your own machine has a lighting desk in it, at /light. Not a plugin and not a separate program: the same install that serves your projects also drives an Art-Net or ENTTEC rig, from the first fixture to the last scene of the night. The top bar says Light and names the wire in use (Art-Net, ENTTEC on its port, or sACN), and Identify under OUTPUT decides by the widget\'s own answer, so a di.iiii node on USB is recognised as one.',
            'It opens on five pages, and they are five different jobs:',
            { list: [
                'Setup — patch the rig. Add each fixture, give it a profile and an address, and drag it into place on a plan of the room, so the desk looks like the room you are standing in. The plan is not a fixed canvas — pan and zoom go as far out as the rig needs, so a truss run or a followspot off to one side has somewhere to sit.',
                'Control — the desk proper. Fixtures, colours, a master, scenes, chases, effects and LFOs; save what you are looking at as a scene and give it a name you will recognise in the dark. Looks stack on layers with their own fader, so a colour chase and a strobe can run at once instead of one replacing the other, and a look can follow the room instead of the patch order — Line sweep, Radar and Grid are one-press starters for a wave crossing the floor, a beam turning round its centre, and two waves crossing into a moving grid. Drag a fixture on the Setup stage and it moves inside every one of them.',
                'Touch — the show surface. Big scene buttons, made for a phone in one hand at the back of the room. A show built from looks and a cue list rather than saved scenes shows exactly that: the cue bar on top (the cue that is on, the next one, and big GO, back, stop and loop buttons) and a Looks grid where one tap puts a look on and the tile that is on says so. Sections with nothing in them stay out of the way. A phone can only get there when di.iiii was started with di up --lan; the desk’s Phone box shows the address and a QR code when it can, and says so plainly when it cannot.',
                'Fader — plain channel faders, for when a fixture is doing something no profile explains and you need to poke a channel by hand.',
                'MIDI — map a controller. Mappings live with the desk, not in one browser, so the same knobs work from any screen you open it on.'
            ] },
            'A screen reader or the keyboard can use the desk: the dimmer limits, the tempo box, the universe list, the zoom buttons and slider, and the fixture library all have names, and Tab reaches the library to scroll it with the arrow keys.',
            'Opened from a project — Projection\'s Light button, for one — the lighting desk knows which project sent you. Its top left reads ← and the project\'s name, and one press takes you back to that project in Studio; beside it, Studio, Nodes and Projection open the same project in each tool. It keeps that for as long as the tab is open, whichever of its five pages you are on. Opened on its own, at /light, it has only the one door home, to your spaces.',
            'One rule that matters more than any other: output is OFF until you switch it on, under OUTPUT. Until then the desk runs, the stage view moves, scenes recall — and nothing leaves the machine. A dev server on a shared wifi can never blast a frame at somebody else\'s rig by accident, and a rig only ever lights when a person decided it should.',
            'The rig is yours. Nothing in the desk is patched to any particular room — you name the fixtures, you set the addresses, you save the looks.',
            'A channel you hold on the Fader page is yours. A script or another session that holds channels does so under its own name, and when it lets go it lets go of its own channels only — never of yours. Hover a fader somebody else holds and it says who. Release all and Release held let go of your channels; when others still hold channels there, the desk names them and asks before releasing those too.',
            'Fan spreads one value across several fixtures in a single gesture. Select the fixtures in the order the values should run — click them one after another — and at the foot of the attribute panel choose the attribute, a style (line, reverse, centre, mirror, repeat, cluster, random) and the two ends, then press Fan. A line from 0 to 255 over four fixtures sets them 0, 85, 170 and 255 in the order you picked them. The result is ordinary values on the fixtures, so it records into a look like anything else; nothing keeps running afterwards.',
            'Each space has its own light show. Open the desk from a space — the bar, or Projection\'s Light button — and it runs that space\'s show: its patch, scenes, looks and MIDI map, kept beside the space\'s rooms, so it goes wherever the space goes, in its file too. Opened on its own, at /light, the desk runs whatever show it has loaded, the way a lighting console has one show loaded at a time; a phone that scans the desk\'s QR drives the same one. Your machine keeps its own show as well, where it always was. A space that has no show yet, on a machine that has one, offers it once: Use this machine\'s show for the space copies it, and the machine\'s show stays as it is. Where the light leaves the machine — Art-Net, the USB widget, the addresses under OUTPUT — belongs to the machine and never travels in a show.',
            'A graph can play the desk. Drop a DMX Out node into a canvas, leave it on its default rig, and Master, Channel, Value, Blackout and Scene are wired straight into the desk you just patched — an oscillator on a lamp, a scene name recalled by a button, a whole rig blacked out by a wire. See “DMX Out: the graph lights the room”.',
            'Studio can show the rig in the room. When a lighting desk is running on the machine you are using, Studio\'s Display row grows a Lights button. Switch it on and every patched fixture appears in the 3D view as a small marker glowing in the colour and at the level that fixture is giving out right now — change a colour on the desk and the marker follows; black the rig out and the markers go dim grey, still there. It only looks: nothing in Studio can move a lamp, the markers are not objects, they are never saved with the project and a visitor never sees them. For now the desk\'s plan is simply laid across a ten-metre square of floor, because a fixture does not yet know how high it hangs.',
            'A lamp in the room can know which lamp it is. Select a point, spot or directional light in Studio and its Desk section has one field, Fixture: the number that lamp has on the desk, the `3` in `3.Back left`. While the desk is running here the field is the desk\'s own list; anywhere else it is a plain number, so a room made on the road is joined to the rig at the venue. Once a lamp has a number it stops showing its authored colour and brightness while the desk is live and shows what that fixture is actually giving out — the desk\'s colour, the desk\'s level scaling the lamp\'s own intensity — and goes back to what you authored the moment the desk is gone. Only the number is saved with the project; the fixture\'s universe and address stay with the machine, where they belong. And positions go back the other way, once, on a button: with Lights on, Send positions to the desk moves every joined fixture on the desk\'s plan to where its lamp stands in the room, and tells you how many it moved — or that there is no desk on this machine.',
            'A console can drive the desk. A lighting console — a grandMA3, an Eos, onPC on a laptop — can send its universes over Art-Net or sACN to this machine, and the desk follows it: every lamp in the room joined to a fixture shows what the console is doing, so the room works as a visualiser. It is off until you turn it on in Setup, under Input: switch it on, tick the network the console is on, tick Art-Net, sACN or both, and type the universes to listen to. Universe 1 here is Art-Net 0:0:0 and sACN 1; each line shows both numbers. The desk answers the console\'s search for nodes, so it appears on the console as a visualiser with those universes. Per universe you choose whether the console replaces the desk\'s own playback (follow the console) or mixes with it (HTP), and how two consoles on one universe mix (HTP or LTP; a higher sACN priority simply wins). When the signal stops the desk takes the rig back, or holds the console\'s last look if you asked it to. The line at the top of Setup and the in: pill on every page always say which console the room is following, or since when nothing has arrived. The desk\'s Blackout still beats the console. A universe that comes in over one protocol is never sent back out on that same protocol, so nothing loops. The ports to open on a firewall are UDP 6454 (Art-Net) and UDP 5568 (sACN).',
            'The stage plan carries more than lights. Line, Radar, Ring and Spot sit on the Setup and Control stage toolbars: drop one on the plan and it lights what it passes over — a bar sweeping across the rig, a beam turning round its centre, a ring growing out of a point, a spot you drag by hand. Each keeps the look\x27s own colour; outside it the lights fall to its floor (Depth). Every object is in the list in the corner of the stage, where a click selects it and ✕ deletes it, and the strip under the stage sets its speed (beats on the desk\x27s tempo, or seconds), direction, easing, phase, once or loop, spin and pulse — or makes it travel from A to B. A scene saved while objects run brings them back. The Label tool puts a name on the plan — DJ, Stage edge, Door — that is never a fixture: no DMX, never picked by All, and Fit frames it with the rig.',
            'Video lights the rig like pixels. Press Video on the stage toolbar and pick a picture: NDI (a source on the network, received by this machine itself — Resolume\x27s NDI output, OBS, TouchDesigner; NDI® is a registered trademark of Vizrt NDI AB), a window or a screen, a camera or capture card, a file, an address, WebRTC (a WHEP address), or the built-in test patterns. The picture lies on the plan under the lights, and every light under it takes the colour of the pixels beneath it, about thirty times a second. Mix sets how much the picture wins over the look, Sample how big an area each light averages; drag the picture to place it, Fit lays it over the rig, Animate moves it from A to B and makes the mix breathe. Master and Blackout still reach every pixel-mapped light. The colours are never saved: a second after the page stops sending — Stop, a closed tab, a sleeping laptop — every light is back on its look. On a machine without the NDI runtime, NDI Tools\x27 NDI Webcam or OMT Mini brings a source in as a camera instead, and the strip says how to get the runtime.',
            'Scenes can run on by themselves. Right-click a scene, Follow…, and give it a wait: after its fade and the wait the desk goes on to the scene you pick, or to the next one in the list — a sequence that keeps running with no page open. A scene that follows shows its wait on its row, and the running step and the time to the next sit beside the transport. Colour effects — Hue, Chase, Swap — sit beside the FX pads on Control and Touch and recolour the look on the beat; the wheel skips green, and Swap turns each colour to its complement (red to cyan, purple to gold).',
            'The desk lives on a local di.iiii only — `di up`, or npm run dev. A hosted diiii.xyz has no /light in it at all, on purpose: a lighting desk is a thing that reaches hardware in a room, and the room is where you are. Asking a hosted address for /light says exactly that, and offers the install — it used to hand back an ordinary di.iiii page with no explanation at all.',
            'Before the desk throws something away — unpatching a fixture, clearing the MIDI map, a whiteout, deleting a scene, a layer, a look or a set, forgetting the Wi-Fi of a node, restarting or erasing the node — it asks one way: a bar at the foot of the page with Cancel and the action in words. It never freezes the page, so the panic key and the live output keep working while it waits. Cancel has the focus and Esc says no. The bar waits as long as you need; it never answers for you.',
            'A look can glide. A look made by a script or brought in from a file can carry a path for each moving lamp, finer than a step of a look can hold. The desk then writes the coarse and the fine channel of pan and tilt in every frame, so a slow move runs smooth instead of in small jumps you can see. Looks without a path play as they always did. There is no editor for these paths on the desk yet: changing pan or tilt in a step does not move a lamp that has a path, while the lamp\'s own pan and tilt correction still does.',
            'Scenes live in containers. On Control the top row is your containers, each a coloured tab over its tiles — no automatic groups, nothing sorted behind your back. A scene that is in no container shows under Unfiled, a tab that exists only while something is unfiled, so nothing can vanish. Click a swatch to recolour, double-click a tab or its name to rename, + saves the look as a new scene in that container (its name opens selected on the tile, ready to type), and Delete container moves its scenes to Unfiled. Drag a tile onto a tab to file it. ▶ Chase runs the container, or the scenes you selected in it, with the Hold and Fade beside it. Right-click a tile for the rest: key, MIDI pad, rename, fade, overwrite, add to chase, delete. The Touch page shows the same containers and remembers its own open tab, so picking one on the phone never moves the desk. A scene that follows on to the next one goes to the next in its container.',
            'Colours you keep. The Color tab has a palette menu — sixteen built in, plus any you save — and a Favourites row: + adds the colour you just used, ••• switches to removing, and Save favourites keeps the row as a palette of its own. Palettes and favourites are part of the show.',
            'Every value takes the same gesture. Drag a fader tile sideways to change it — Shift for fine, Ctrl for coarse. The mouse wheel moves only the control you last clicked (it wears a faint outline), so the wheel over anything else still scrolls the page. Double-click a readout and type a percentage.',
            'Effects on part of the rig. With some lights selected, an FX pad acts on those lights only and the line above the pads says who it is acting on; Back to rig hands them back to the rig-wide effect. With all or none selected the pads act on the whole rig, as before. On a stage, a plain click on a light that is already selected narrows the selection to it.',
            'The Stage page is the rig full-size. The Stage tab holds a large stage with its tools down the side, full-screen and a pop-out to a second window; beside it an inspector for what you selected — dimmer, colours and favourites, the effect pads and colour effects — or, with a Line, Radar, Ring or Spot selected, its editor; along the bottom your containers, Follow, Master, BPM, Tap and Blackout. F fits the rig. Each page keeps its own zoom, so zooming the Stage page leaves Control where it was. Lights are drawn in flat colour. Its Video section is always there: drag the picture on the stage, or step it with Move — the arrows move it one grid square (Shift for five), − and + resize it — and Fit lays it over the lights. Drag the line between the stage and the inspector to give either one more width — a wide inspector lays its sections out in two or three columns, so there is less to scroll; double-click it to put it back.',
            'Any button can have a key. Press ⌨ in the top bar and the desk is in learn mode: every button you can map shows a dashed edge. Click a scene tile, an FX pad, a container tab, a page tab or a top-bar button, then press a key — that key now presses it, even when its page is not open. One key means one thing: give a key to something new and the desk says where it was taken from. B stays blackout and cannot be given away, and neither can the Blackout buttons or the output switch. The panel moves where you drag it; Export saves the mappings as a file and Import brings a file back (it replaces what is there); New clears them after asking.',
            'Show file keeps the show safe and moves it. The Show file button in the top bar (and one on the Patch pane) opens a panel with three jobs. Export downloads the whole show as one file, named after the show and the time, with this browser\x27s key mappings if you leave that ticked. Import reads a file back and shows what each way of importing would change before anything does: Add scenes and containers (yours stay), Replace everything, or Patch only (its lights, your scenes). It warns about every light that would be unpatched. Master, blackout, the output, the DMX input and the network settings are never taken from a file, because they belong to this machine and not to the show. Snapshots are named copies of the show kept beside it, 50 at most, one folder for each show. Every import and every restore saves a snapshot of the current show first, so Undo is one press, and the oldest automatic snapshots go first when the folder is full. A file exported from the studio desk imports here too.',
            'The Touch page shows the rig in a small corner. Top left, beside the filter and the container tabs, is the stage as it is lit now, with every light numbered: − and + zoom, ⤢ fits the rig, ▾ folds it away and the page remembers. It is a window onto the rig, not a plan: a finger pans it and two fingers zoom it, and nothing on it can be moved by touching it. On its FX tab the Master sits beside Speed — the same master as the Master tab and the Control page, so a drop never needs a tab change.',
            'Moving things on the stage. Setup, Control and the Stage page share one set of tools: Select (drag a box round lights), Hand (drag empty stage to move around it, drag a light to move it) and Snap to grid, the dotted button, which is on until you switch it off. There is one grid, 0.05 of the stage: the faint lines are the grid, and a light, a label or an object you let go of lands on a line, a group keeping its shape. The two buttons after the arrange tools make the lights smaller or bigger on that view; the size is kept in this browser, per view, and is never saved in the show. A label is picked up and renamed like before, and while it is selected a small bar beside it sets its size and deletes it (Delete or Backspace does too). A new Line, Radar, Ring or Spot starts inside what you are looking at, on the grid, with its handles in reach; pick it from the Objects list, drag its centre or its size handle, Delete removes it, and its editor sits under the stage, not over it.',
            'Aiming the moving lights. Every light with pan or tilt has a home trim: in Setup under Limits for the selected lights, or on the Aim page, where each moving light has a Pan and a Tilt fader, universe by universe. Step sets how fine the trim goes, 1, 0.1 or 0.01 of a DMX step, for the number arrows and the faders alike. A light with fine pan and tilt channels takes the fractions through them; a light without them stays in whole steps. Move pan and Move tilt swing the selected lights (on the Aim page, one universe at a time) a little way and back for four seconds, so you can see which way each one turns: one that turns the other way from the rest wants Invert, one that moves on the wrong axis wants Swap. Pressing the same Move again while a light swings keeps it swinging for a few seconds more, and pressing the other one lets the first finish its swing while the new one starts. The swing is never saved, and every light ends exactly where it began.',
            'The Camera page shows a camera picture live. Any camera the machine lists as a video device can be chosen there (the choice is kept on the desk machine, in camera.json beside the show, not in a show). 360 is a view inside an equirectangular picture: drag to look around, wheel or pinch to zoom, double-click or Centre to look straight ahead. Flat shows the whole frame. The desk asks the camera for about one picture a second only while the page is open and the tab is showing; about ten seconds after the last request it lets the camera go, so a desk nobody is looking at holds no camera. A camera another program is using is not taken from it: the page says it is in use and tries again a few seconds later.',
            'Ctrl+Z takes back your own last change (since 4 December 2026). On any page, Ctrl+Z (Cmd+Z on a Mac) undoes the last thing you changed on the desk, and Ctrl+Shift+Z or Ctrl+Y does it again; the line at the top says what was undone. It reverts only what your own edit touched — the scenes, containers or lights it changed — and leaves alone anything another screen has changed since. The patch and the addresses are never undone this way. The history belongs to this tab and this show: a reload, or opening another show, starts it empty.',
            'Each page keeps its own view of the stage. Control, Touch and the Stage page each keep their own zoom, position, light size and tool (Select or Hand), so looking closer on Touch stays closer instead of jumping back to the whole rig on the next refresh. Setup still frames the whole plan each time it opens. Its Library and Patch list are always open when Setup opens; Patch ▾ in the Aim panel folds them away, and this browser remembers it.',
            'A WLED strip gets an Effect tab. Select a fixture on a profile named “WLED effect 15ch” (WLED\x27s DMX Effect mode, its effect number on aux 1) and an Effect tab appears after Beam: the colour-free motion effects first (Breathe, Wipe, Sweep, Scan, Theater, Running, Chase, Scanner, Lighthouse, Meteor, Sinelon and more), then Move, Twinkle and Pulse groups. A press picks the effect and moves your own colour over black; your colour, dimmer and speed stay as you set them. Reverse and Mirror sit in the tab head, with the effect speed and intensity.',
            'Range is a colour effect that goes there and back between two colours you choose, the way that never passes through green: red ↔ cyan runs red, pink, violet, blue, cyan and back. Pair and Spread work as they do for Hue.',
            'Group faders and the Allen & Heath XONE:K2. With a K2 plugged in (Chrome or Edge: Firefox gives a page no MIDI), its preset on the MIDI page builds four group faders from the patch — Bulbs (the plain colour lights), Beams (everything that moves), LED (a WLED or pixel strip) and Strobe (a still light with a strobe channel) — and a one-channel dimmer is in none of them, so nothing on the K2 reaches a master dimmer. A group fader sits on top of the scene, like the master: pull one down and its lights run darker while the scene keeps running; nothing is written into a scene. The K2 is laid out in four columns, Strobe, Bulbs, Beams and everything: colour knobs (a push puts the scene\x27s colour back), colour to white, how much the scene moves (0 = still), beam zoom and ring glow, on / off, strobes and white chases that run only while the button is held, blackout, next colour and a red ↔ cyan colour turn; the endless knobs move pan, tilt, tempo and effect depth from wherever they are. Bulbs, beams and the strip never strobe faster than three a second. The grid plays the container open on Control, sixteen scenes at a time: Layer pages through them, and on Layer 3 the grid picks the container. What the K2 does is held on the desk, never in the show file, and picking a scene by hand puts that scene\x27s own look back.',
        ],
        tags: ['light', 'lighting', 'dmx', 'artnet', 'enttec', 'desk', 'scene', 'show', 'stage', 'performance', 'local', 'di up', 'lan', 'phone', 'rig', 'fixture', 'marker', 'studio', 'index', 'positions', 'back', 'project', 'nodes', 'projection', 'input', 'console', 'grandma3', 'sacn', 'e1.31', 'visualiser', 'merge', 'htp', 'ltp', 'video', 'ndi', 'pixel', 'mapping', 'objects', 'radar', 'label', 'follow', 'colour', 'undo', 'ctrl+z', 'wled', 'led strip', 'range', 'k2', 'xone', 'group faders', 'submasters', 'midi'],
        updated: '2026-12-25'
    },
    {
        id: 'ai-restyle-camera',
        category: 'Editing',
        title: 'AI restyle: the camera, as a prompt says it should look',
        summary: 'A camera surface on the projection map can send the room through an image model on your own machine and put what comes back on the wall — live, and with no internet.',
        body: [
            'On Projection, a surface whose source is a Camera or a Stream has an Analysis menu. Next to Motion glow it offers AI restyle. Choose it and two things appear: Prompt — what the picture should become, in words, like “oil painting, deep blue and gold” — and Strength, how far the picture may drift from the camera. Low keeps the room recognisable; high keeps mostly the words.',
            'The picture is made on YOUR machine, not in the cloud. A small program, the live-AI engine, runs next to di.iiii and turns each camera frame into a new one; di.iiii passes the frames to it and draws what comes back. It works in a room with no internet, and nothing you film leaves the machine.',
            'It keeps up with the room rather than falling behind it: a new frame goes to the engine only when the last one has come back, so the wall is always one step behind what is happening, never a queue of old pictures.',
            'Change the prompt or the strength while it runs and the wall follows without a blink — and, like every mapping setting, from any desk following the project.',
            'No engine running? The surface says so, in words, and keeps trying — start the engine and the picture appears without reloading anything. The engine and how to start it are described in scripts/liveai/README.md.',
            'AI restyle lives on a local di.iiii only — `di up`, or npm run dev — the same as the lighting desk and the NDI® source. A hosted address has no engine and does not offer one.'
        ],
        tags: ['ai', 'restyle', 'camera', 'stream', 'projection', 'mapping', 'live', 'prompt', 'stable diffusion', 'sd-turbo', 'local', 'offline', 'effect', 'analysis'],
        updated: '2026-10-01'
    },
    {
        id: 'lights-on-a-place',
        category: 'Editing',
        title: 'Hanging a lamp: aim, beam, shadow',
        summary: 'A spot light is rigged the way a lamp is rigged — point it with pan and tilt, switch the beam on so you can see the throw, and let the room throw shadows.',
        body: [
            'A spot light in a room is a lamp on a bar. It hangs somewhere, it points somewhere, and until now the only way to point it was to drag a rotation gizmo and hope. Select a spot light and its Transform section now has the two numbers a lighting person actually aims with, in degrees.',
            { list: [
                'Tilt — how far the lamp is swung off straight down. 0 is dead down on the deck. 90 is flat, across the room. Past 90 is an uplight, pointing back up at the ceiling.',
                'Pan — which way round the vertical that swing is pointed. 0 sends it the way the room\'s own camera looks; turn it to walk the beam round the walls.'
            ] },
            'Set the pan first and then tilt into the room, the way you would on a ladder: a lamp hanging dead down has no direction to keep, so the pan you chose is held until there is a tilt to use it. Nothing new is saved for this — pan and tilt are the lamp\'s own rotation in the fixture\'s language, so a lamp aimed by dragging reads back here as numbers, and a lamp aimed here moves under the gizmo.',
            'THE BEAM. A lamp\'s Beam section switches on the throw itself: the cone of light in the air between the lamp and what it lands on, the way a beam shows in a hazed room. Haze is how thick that air is. The beam is off in every room until somebody switches it on, and it takes the lamp\'s own colour — so a lamp joined to a fixture on the lighting desk beams in the colour the desk is emitting, live, and goes out when the desk takes it out. A beam ends at the first thing it meets: the building, and the rig\'s own solid steel — a truss, a tower, a crane bridge or girder flagged as steel — so a beam aimed through a crane stops at it. A lamp\'s own mount never stops its own beam.',
            'The cone is drawn as far as the lamp reaches, so set the lamp\'s Distance to roughly where the light actually lands. A lamp with a 15-metre reach hung in a small room draws its cone straight through the floor.',
            'BEAM ONLY. A whole rig is too many lamps for a browser: every lamp that really lights the room costs every pixel, and with shadows on a phone refuses past about a dozen. Tick Beam only (no light) and the lamp keeps its cone in the air but lights nothing — so a rig of ninety heads can hang complete, every beam visible, while a chosen dozen actually light the walls and the floor. A lamp with no beam never goes dark this way; the switch only means something while the beam is showing.',
            'SHADOWS FROM THE ROOM. Under Project → Render there is Lamps throw shadows. Switch it on and the lamps in the room cast: a pillar standing in a beam puts its shadow on the floor behind it, a person-sized box makes a person-sized shadow, and a scanned venue\'s own walls catch what is thrown at them. Shadow detail chooses how sharp the edge is — Sharper costs more, and a phone will feel it. It is off unless a room asks for it, because a shadow pass over a big scanned room is not free. A room with many lamps still gets shadows: the twelve lamps putting the most light into the room at that moment throw them (fewer on a phone whose graphics chip has fewer slots), and they move to the next lamps up as a look changes.',
            'What a visitor sees is what you see: the beam and the shadows are part of the room, so they arrive with it in a published space and in walk mode, not only in the Studio.',
            'THE ROOM\'S AIR. A room can say how hazy its air is (renderSettings.atmosphere). When it does, every beam is drawn as the light the haze really scatters toward you: as bright as the lamp is, brightest looking back up toward the lamp, fading with distance, ending on whatever it hits, with the soft veil an eye sees around a very bright light. The beam and the wall it lands on then answer to the same exposure, like one photograph. A room that says nothing about its air keeps the plain cones. MOLEN is the first room with air: its night is black, and the little light the hall has comes back off what the rig lights — red in the red room.',
            'THE SAME AIR FOR EVERYTHING. The haze dims what you see through it the way it dims the beams: a wall across a hazed hall keeps only part of its light, less the farther it is, so depth reads as it does in a real room. A lamp\'s light falls off with the square of the distance all the way, with no cut-off; its beam keeps its own drawn length. A laser is drawn as what it is \u2014 a line a few millimetres wide, as bright as the power of its colours makes it in that haze \u2014 never a wide cone. A bright line reads as a white core with its colour glowing around it, as a camera sees a laser in haze; the lens glow of the lamps never merges the laser lines, and where a line meets a wall, the roof or the floor it lights a small dot there. A room can also work its haze out from a single machine in a big hall: thick around the machine, thin across the hall. That is an estimate from published numbers, and the room says so until the haze is measured.',
            'A LASER IN TIME. A laser can hold a list of frames and a period in seconds instead of one still drawing: the room plays them in order, again and again, picking the frame from the server\'s clock, so everyone watching sees the same frame at the same moment. A laser with one still drawing draws it exactly as before.',
            'A BEAM STOPS AT THE FIRST SURFACE. A lamp\'s beam ends where it meets the building — a wall, the roof, the floor — wherever it is aimed now: turn it, or let a scene re-aim it, and the beam is measured again along its new line, so nothing ever shows through the roof or out of a wall. Each line of a laser ends on its own surface. The haze is air inside the building only, so from outside the hall no beam glows above the roof, and a lamp\'s light reaches no further than twice the distance to what it lands on.',
        ],
        tags: ['light', 'lamp', 'spot', 'spotlight', 'aim', 'pan', 'tilt', 'beam', 'haze', 'air', 'exposure', 'shadow', 'shadows', 'rig', 'stage', 'studio', 'render', 'laser', 'fog'],
        updated: '2026-10-15'
    },
    {
        id: 'the-rig',
        category: 'Spaces & access',
        title: 'The rig: machines in one room find each other',
        summary: 'Every di.iiii on the same network finds the others by itself, shows what each machine has, and takes a cue or a blackout from any of them — whatever version each one runs.',
        body: [
            'Start di.iiii on two or more machines in the same room with di up --lan — a laptop, the old machine by the projector, a Raspberry Pi — and within a few seconds each one knows the others are there. Nothing to type: a machine announces itself on the local network, and the first hello makes both sides know each other.',
            'Every machine carries a card: what it is (Studio, Stage or Hands — a full workstation, a box by a screen, a box with no screen), which screens are plugged in, sound in and out, cameras, serial and MIDI ports, its network, how hot it is running and how busy. A Pi that is short of power says so on its card before the show, not during it.',
            'A cue is a named thing to do, sent to a machine: ping, reload the output, show a page. A machine only runs cues it knows; anything else is politely refused, never half-done.',
            'Blackout works from any machine in the room, always. The machine receiving it turns its projection output black at once, and its lighting desk too if one is running — and it says who called it.',
            'Versions do not have to match. From this release on, two machines meet by agreeing on what they both know and simply not using the rest, so an older stage box still takes a cue and a blackout from a newer laptop. Updating is an offer, never a condition.',
            'A room can have a name and a key. With DI_RIG_ROOM set, machines only pair inside the same room; with DI_RIG_KEY set, every cue and blackout must be signed with that key, so a stranger on the same wifi cannot black out your show. Set DI_RIG=0 to switch the whole thing off.',
            'A machine started without --lan is private: the others cannot see it, and it cannot see them to pair. That is on purpose — a machine that takes cues from the network is a machine anyone on that network can aim — but it is never a secret. di status says it on its own line (visible or private, discovery on or off, how many machines are in the rig, and the command that changes it), the server says it once in its log when it starts, and the Desk shows a quiet line: this machine is private — other di.iiii on the network can\'t see it · di up --lan.',
            'A private machine whose pages already answer the network (started some other way than di up, with no HOST set) still listens, and the Desk says how many other di.iiii it can hear. It also tells the others it is there, so a machine that is open shows a di.iiii at <its address> is on this network but private — the answer to the question "why is that one missing?". A machine started with plain di up puts nothing on the network at all.',
            'The rig lives on a local di.iiii only — a hosted diiii.xyz answers none of it. The design, including jam and show modes still to come, is in docs/architecture/RIG.md.'
        ],
        tags: ['rig', 'lan', 'network', 'machines', 'discovery', 'blackout', 'cue', 'stage', 'projector', 'pi', 'versions', 'local', 'di up', 'show', 'jam', 'private', 'visible', 'missing', 'di status'],
        updated: '2026-09-24'
    },
    {
        id: 'the-machine-under-the-projector',
        category: 'Spaces & access',
        title: 'The machine under the projector',
        summary: 'One line turns an old laptop into the box that shows your wall: it starts itself at login, puts the projection back if anything stops, never goes to sleep, and gives the machine back exactly as it was when you are done.',
        body: [
            'A venue box is not a laptop you sit at. Nobody is standing there to click a dialog, dismiss a "restore pages?" bar, or start the browser again after a power cut — and everything on the screen is on a wall in front of an audience. di stage is that machine, in one command.',
            'On the machine by the projector: di stage join <space> --from <address of your laptop\'s di.iiii> --key <the key di invite printed>. It follows the space, writes one entry that runs at login, and starts one supervisor. That supervisor keeps the server up, keeps one full-screen browser alive on the screen, and holds the machine awake for exactly as long as it is running.',
            'The screen never shows an error. The browser always opens on a black page first, with one dim line in a corner saying what it is waiting for, and moves to the projection only once the server answers. If the server stops mid-show, the wall goes black at once and the repair happens behind it — a browser pointed straight at a dead server shows a light grey error page, and a light grey rectangle is the one thing that must never appear on a projection.',
            'Nothing on the machine is permanently changed. The "do not sleep" is a request that lasts as long as the process — no power plan is edited, no setting is left behind. Everything else that join writes is recorded in one file, and di stage leave replays that list: the login entry, the follow, the one line it added to the settings, and the folder it made. Nothing it did not write is touched, and the space and your work stay exactly where they were.',
            'di stage status is the one screen to read from somewhere else: the server, the follow, which kind of autostart is in force, whether the machine is being held awake, and for each screen what it is showing — or, when it is not, the projection page\'s own reason for being black (no surfaces yet; every surface switched off). It exits with an error if any screen is not showing, so it works as a health check and not only as a look. Add --json for something that is not a person.',
            'What it deliberately does not do: sign the machine in, switch it on after a power cut, replace the desktop, install a browser, OBS or NDI, or make the network between the machines. Those are the venue\'s job, and a tool that pretended otherwise would be lying about what happens at 8pm.',
            'Two screens from one box is a choice on the desk, not a script on the machine. In the projection desk, beside Output, Show on lists every machine that is in the space and each of its screens; pick one and that mapping opens on that screen, full-screen, on the machine you named — one for the projector, one for the laptop panel. The stage box checks where the window actually landed and puts it right once; a screen it does not have is one honest line in di stage status; unplug a display and its window closes, plug one in and it opens; two displays showing the same picture are reported, never switched. Leave Show on at any screen and the box does what it did before: the one mapping in the space, on the one screen.',
        ],
        tags: ['stage', 'projector', 'kiosk', 'venue', 'appliance', 'autostart', 'di stage', 'exhibition', 'installation', 'unattended', 'rig', 'mapping', 'show'],
        updated: '2026-09-21'
    },
    {
        id: 'projection-mapping',
        category: 'Spaces & access',
        title: 'Putting a space on a wall',
        summary: 'Point a projector at a wall, drag each surface onto the shape it belongs to, and the work runs there — no separate mapping software.',
        body: [
            'Projection opens a mapping, at diiii.xyz/{space}/map/{project}. A mapping is a project whose contents are other projects: a list of surfaces, each one a four-cornered shape on the wall with something playing inside it.',
            'SCREENS AND VISUALS (since 25 October 2026). The desk keeps where things are apart from what plays. Screens, on the left, are the wall: pick how it is built from “Add screens” — one screen, two to five side by side, or a grid — and each screen shows its own piece of one big picture, the size of the output. Five LED panels of 640×1440 on a 3200×1440 output each show their fifth of it, pixel for pixel. Drag a screen’s corners and its piece bends to fit; the piece itself stays where it was. “Unwarp” puts the corners back.',
            'Visuals are the row along the bottom. Drop video, image or HTML files anywhere on the desk and each one becomes a tile. Click a tile — or press 1 to 9 — and it fades onto the whole wall over the Fade time; 0 is black. Drag a tile onto one screen and that screen plays it alone, fitted to its shape, while the rest of the wall carries on; set the screen’s Plays back to “The wall” to rejoin. ⋯ on a tile renames it, swaps its file or removes it. Playing is a performance, not an edit, so Ctrl+Z after a show undoes your last change, not the last visual. An HTML visual is one self-contained page; it runs sandboxed, with no access to your session, so a page from anywhere is safe to put on the wall. The older way — a surface with its own source, and cues — still opens and still works.',
            'THE DESK, LIKE RESOLUME (since 10 November 2026). The desk is where you play, not where you line up: lining screens up is the Mapping window. On the left, big, are the two monitors: Output (the wall as it is, every screen) above Preview (the open clip alone, with its effects). It is one desk: drag the lines between its parts to make any of them bigger, and double-click a line to put it back. On the right are the clips, and under them the open clip’s effects. Click a clip’s picture to play it on the wall and open it, so the playing clip takes effects straight away; click its name to open it in Preview and in the effects without touching the wall. LIVE marks what is on the wall, PREVIEW what is open. An HTML clip gets its picture the first time Preview shows it. A clip can also have SETTINGS of its own — an op-art loop has its line thickness, how many lines or squares, how the cubes play, its speed and how much it follows the music. The clip tells the desk what it has when it loads, and they appear at the top of its panel, above the effects; Reset puts them back. The wall plays the same values. A page you make yourself can do the same: post { type: “di-visual-params”, params: […] } to its parent and listen for { type: “di-visual-set”, values } — the way an ISF shader declares its inputs. Press + beside an effect in the list (or double-click it) to add it to the open clip, or drag it: anywhere onto the effects panel (between two cards puts it there), onto a clip, or onto a monitor — over Output, the left half adds it to the clip that is playing and the right half to the whole wall. Effects run top to bottom and their settings sit one under another, names in one column and bars in the next; switch one Off to bypass it, drag a card by ⠿ (or use the arrows) to change the order, and right-click a setting or double-click its name to reset it. A clip keeps its own effects wherever it plays. The Composition tab holds effects for the whole wall, applied after each clip’s own; a screen that plays one clip alone skips them. Sixty-four effects come in six groups: Colour (Hue Rotate, Saturation, Brightness / Contrast, Invert, Black & White, Colorize, Threshold, Posterize, Levels, Colour Balance, Duotone, Channel Swap, Solarize, Colour Cycle, Heat Map, Pop Colours, Exposure / Gamma, 4-Colour Palette — the picture in four colours of your own, by brightness), Transform (Transform, Flip, Mirror, Tile, Kaleidoscope, Scroll, Pulse, 3D Turn, Polar, Slice Shift), Distort (Wave Warp, Pixelate, Shift RGB, Blur, Wobble, Ripple, Twirl, Bulge / Pinch, Shake, Glitch, Displace, Liquid, Block Shuffle, Pixel Stretch, Zoom Blur), Stylize (Edge Detect, Vignette, Halftone, Hex Pixelate, Scanlines, Noise, Sharpen, LED Screen, Line Screen, Contours, Dither, Emboss, Checker Flip, Contour Stripes — smooth stripes that follow the picture’s light and dark, still, stepping on the beat or flowing — and Depth Scan, a bar that sweeps down the picture and lifts it into relief), Key (Luma Key and Chroma Key make the dark parts, or one colour, see-through; Shape keeps only a shape of the picture — circle, square, diamond, triangle, arch, column, band, window or half — measured in the screen it plays on (Screen shape, width ÷ height: 2.4 for the studio’s wide screen), several in a row with How many, filled or as an Outline, turned, and moving on the beat without ever bending: Jump to a new place (with several, a different one lights each time), Step through them in turn, or Walk across and round; on the Composition tab every clip plays inside it) and Time (Strobe; Colour Strobe and Beat Wipe, which count in beats). All of them work on video, image, camera, test, colour and HTML clips. A web link or a di project cannot be read as pixels, so it only takes the colour ones that have a filter form, Blur, Transform, Flip and the strobes; the others are marked on its card. LFO (since 11 November 2026): the ~ after a setting makes it swing by itself with the beat, like Resolume’s BPM-synced parameters. It works on effect settings, a clip’s own settings and the clip’s opacity. The first ~ starts it at once (a sine, one bar long, swinging over half the slider) and opens a strip under the setting: On / Off, the wave (sine, triangle, saw, square, random — each is at its top on beat one), Every (¼ beat to 16 bars) and Depth (how far it swings). It swings over a stretch of the slider that holds the slider’s own value, so a setting pulled to its top swings down from there; the pale stretch on the slider shows where, and an amber mark rides the beat. Speeds (a spin, a strobe’s rate, a clip’s Speed) take no LFO, because moving them would make the picture jump. The beat comes from the tempo box at the top of the effects panel: type a BPM or press Tap on the beat (the last tap is beat one). While the bar show’s engine runs on the same computer, its tempo leads instead and the box says SHOW; the four lights count the bar. The desk and the wall swing together because the tempo is saved with the mapping. Screens, machines, the wall photo and export / import are under More. Preview runs its own copy of the clip: switch it Off when the wall needs every frame.',
            'THE MAPPING WINDOW (made over on 11 November 2026). The Mapping button opens the wall big, with its pieces on it, and nothing to switch between: what is under the pointer decides what a drag does, and the line at the bottom says it in words before you press. Drag inside a piece to move it; drag a corner to pin it where that corner really is on the wall; drag the bar on an edge to stretch that side (shift keeps the shape); drag the round knob above it to turn it. Double-click a piece to bend it: amber points appear, drag them, and under Bend choose more points across or down, and whether the picture runs Straight or Smooth between them; Delete straightens the points you picked. The pieces are listed down the left in the order they are drawn, numbered from 1 — lower in the list is in front; drag to change it, click the dot to hide one. Under them are the layouts as little pictures (one click starts over with that layout; Ctrl+Z brings yours back) and the setups you saved on this computer. On the right, for the picked piece: Shows (its part of the wall picture, or one clip alone); Takes, a small copy of the whole picture with the piece’s part as a box — drag it or its corners and it snaps to the other parts, or press “same as where it lands” to take exactly what the piece covers; Place, every number typed, or scrubbed by dragging its name; Bend; Colour (brightness, contrast, red, green and blue, to match two projectors); Edges (Blend edges fades a piece out towards its sides, so two overlapping projectors melt into one picture); and Layering (Black behind fills the see-through parts with black; Cut-out makes the piece a stencil for the pieces under it). One limit: a web page cannot be bent between points, so it follows its four corners only; videos, images, cameras, test cards and uploaded HTML bend fully. Everything saves as you go and the wall follows live: Done closes, and Revert puts everything back the way it was when you opened the window.',
            'SAFE TO PLAY (12 November 2026). While the bar show’s engine runs, Autopilot in the top bar is the same switch as the pad’s: on, the patterns change with the music; off, the one playing stays until you pick another. A clicked clip keeps the keyboard, so Delete on the clip that is on the wall now asks for a second Delete within three seconds; any other clip, and ×, go at once. Undo brings a removed clip back to the deck but never changes what is on the wall. The Output size and the Mapping window’s wall size are used when you press Enter or leave the box (Esc puts the old number back), so the wall no longer resizes while you type. In the Mapping window a slider or switch you clicked keeps its own keys — Delete and the arrows no longer move or remove the piece — Ctrl+X cuts a piece, and each Ctrl+V lands a step further on. Files that would never show are refused with the reason: an empty file, a picture that will not open, and video a browser cannot play (HAP, ProRes and DXV, Resolume’s own codecs — export H.264 MP4 or WebM instead). GIF and WebP pictures now come in on Windows too.',
            'A projector never sees a wall straight on, so a rectangle of picture lands on it as a slanted quadrilateral. That is what the corner handles are for. Pick a surface, drag its four corners onto the four corners of the thing you are projecting at — a sheet of paper, a panel, a doorway — and the picture is squeezed to fit it exactly. Arrow keys nudge by one projector pixel, hold shift for ten.',
            'Before any of the work is ready, set a surface to a test pattern. A grid, rings, diagonal bars or corner brackets, in white on black, with the surface\'s name across the middle. You align in a dark room against a pattern, not against a finished piece: a picture gives your eye no edge to judge, and the name tells you which shape is whose.',
            'Shapes are rarely rectangles. Press M for the mask and click round the outline you actually want — a cut corner, a triangle, a doorway — and everything outside it goes black. Drag a point to move it, alt-click to remove it.',
            'A surface can show a project from this space, any web page by its address, a video, an image, or a flat colour. The address is the important one: work that was never a di.iiii project — a page somebody made somewhere else — still goes on the wall, live, next to work that was.',
            'Each surface has its own opacity, brightness, contrast, saturation and hue, and a blend mode for where two of them overlap. Projected light is not paint: on coloured paper, some of the colour is simply absorbed, and these are how you claw back what the paper takes.',
            'Corners snap — to the other surfaces\' corners, and to the frame\'s edges and middle — and the line they agreed with is drawn while you drag, so you can see what just happened. There is a grid too if you want one. Hold alt while dragging and nothing snaps at all, for the surface that genuinely sits a hair off its neighbour.',
            'Every change to the mapping can be taken back. Ctrl+Z (Cmd+Z on a Mac) undoes the last one and Shift+Ctrl+Z or Ctrl+Y does it again; the Undo and Redo buttons in the toolbar do the same for a finger on a tablet. A whole drag of a corner is one step, not one per pixel, and the output window follows an undo at once. Firing a cue is not undone — it is part of the show, not an edit — so Ctrl+Z after a cue takes back the last change you made, not the cue.',
            'Put a photograph of the wall behind the surfaces while you work: choose a file, set how strongly it shows through, and trace each paper edge over it. It is never projected — it is there to draw against. Do not expect the traced corners to be final, though. A photo is taken from where you stood, and the projector stands somewhere else; the shapes will still want a pass on site.',
            'Cues are how a wall gets performed instead of operated. Set the wall the way you want it, add a cue, and it keeps that state under a number key — press the key and the wall goes there, over the fade you gave it. Give a cue a hold time and Play walks through them on its own; a hold of zero means the show waits for you. A cue remembers what each surface is showing and how bright it is, and deliberately nothing about where it is: no keystroke should ever be able to move an alignment you spent an afternoon on.',
            'A cue can carry the light as well as the wall. If the lighting desk is running on this machine, a Light button appears in the toolbar and each cue gets a picker holding everything the desk can fire — its looks and its scenes. Choose a look and firing the cue puts it on the desk’s cue layer, where it stays until another cue replaces it; choose a scene and the cue recalls it, fading over the cue’s own fade time. Either way the room and the projection change together. The lighting desk is local only — on diiii.xyz there is no desk to talk to, the picker says so, and a cue that names a scene simply keeps the name until you are back at the venue.',
            'Cues are not only the projection tool’s. They belong to the project, so the same cues appear in Studio as a small row in the control panel and the same number keys fire them from inside the 3D scene — on a phone the row sits above the bottom bar, one finger away. Either way the wall and the lighting desk do exactly what they do when the key is pressed at the mapping desk.',
            'A camera can be a surface, so the room is on the wall beside the work. Surfaces can be duplicated, and one surface\'s shape or look pasted onto another. And a whole mapping can be exported as text and pasted into another machine, which matters because the laptop that drives the projector is usually not the one the mapping was made on.',
            'A surface can also take a picture straight off the network. NDI is how TouchDesigner, OBS, Resolume and most stage software hand each other video, and a surface set to “NDI (source by name)” asks for one by the name it advertises — type “td_out” and it finds “main-desk (td_out_windows)”. You type a name rather than picking a machine because the picture is received by whichever machine is showing that surface, which is usually not the one you are sitting at. The field suggests every source the machines on this desk can see, and the line under it says which of them can show the name you typed — so a wrong name is read here rather than found as a black rectangle on the wall. The Machines list warns about one you have not fixed.',
            'NDI is not part of di.iiii and never travels with it: it is somebody else\'s software with its own licence, so you install it yourself, from ndi.video, on the machine that shows the surface. Until you do, the surface says so instead of going dark, and it says the same thing on a di.iiii that runs on the web — this only works on a di.iiii running on your own machine, because the picture arrives over your own network. NDI® is a registered trademark of Vizrt NDI AB.',
            'Nobody has to go looking for sources. A di.iiii on your own machine keeps watching the network, and the names in the picker and under Machines change by themselves the moment a source appears or goes — about a second, measured on one machine. Under Machines, “NDI on the network” says how many there are right now. Where this machine cannot look — no NDI installed — it says “unknown” and why, never 0. From a terminal, `di ndi scan` prints the same list, and `di ndi scan --watch` follows it.',
            'A surface can also be a screen in the room. In Studio, pick a plane, open its Screen section and choose one of this project\'s surfaces: the plane now shows that surface\'s live picture — the picture network, a video, an image, a camera, a stream, an NDI source, a test pattern, a flat colour — as its own face, unlit, the way a real screen glows in a dark room. Same document, so what you put on the wall in Projection is what the 3D room shows, and there is no second thing to keep in step. A surface that is a project or a web page is a whole page running and cannot be painted onto a shape; a screen showing one draws a dim named plate instead, in the same warm card colours a new surface is born with — nothing white in the room. Screens run in Studio only for now; a visitor walking the published room sees the plane\'s plain colour.',
            'To put the live deck on a screen in the 3D space, open Studio and press Screen in the Create panel. One click makes a 16:9 plane standing in the scene and ties it to a picture surface: the project\'s first surface that already shows pictures, or a new one on the first VJ deck (or Picture Out) of the project. The deck plays on the plane at once, and it is the very same surface the stage shows, so what you see in the scene is what goes to the wall. In the Inspector, Shows lists the surfaces with what each one plays; Open in Projection and Open the deck jump to the mapping and to the deck in Perform. An object that plays a video file has a Live deck row: Show the live deck here instead swaps it for a Screen in the same place, and Undo brings the video back. Without a deck in the project the Screen is made empty; add a deck in Nodes and choose it under Shows.',
            '“Open output” opens a second window with nothing in it but the surfaces on black — no toolbar, no title, no cursor once it has been still. Drag that window onto the projector and put it full screen. Keep the first window on your laptop: the two stay in step, so you drag a corner while watching the wall.',
            'One caution. A surface showing a project or a page is a whole page running, and over a plain http:// address a browser only allows a handful at once — past about four, the rest never load. On diiii.xyz this does not apply. If you are running from a laptop and the bar warns you about it, use video or image surfaces for some of them.'
        ],
        tags: ['projection', 'mapping', 'projector', 'wall', 'exhibition', 'show', 'surface', 'corner pin', 'mask', 'output', 'cues', 'snapping', 'camera', 'lighting', 'light', 'ndi', 'touchdesigner', 'obs', 'resolume', 'network video', 'studio', 'screens', 'visuals', 'led', 'html', 'vj', 'crossfade', 'mapping window', 'warp', 'soft edge', 'edge blend', 'slices', 'advanced output', 'effects', 'preview', 'kaleidoscope', 'strobe', 'composition', 'lfo', 'bpm', 'tempo', 'tap tempo', 'beat', 'autopilot', 'hap', 'prores', 'gif', 'webp'],
        updated: '2026-12-04'
    },
    {
        id: 'joining-a-space',
        category: 'Getting started',
        title: 'Invited to collaborate? Start here',
        summary: 'The whole path from an invite link to your first saved edit — in a browser tab, with nothing to install.',
        body: [
            'Someone sent you a link to a space. You do not need to install anything, clone anything, or open a terminal: a browser is the entire toolchain. (The repo has a developer setup guide as well — that is a different door, for people who want to run di.iiii itself, and you can ignore it.)',
            { list: [
                '1 — Open the link. It carries the invite; the space opens as soon as access is granted.',
                '2 — Sign in with GitHub or Google when asked. Sign-in brings you back to the page you started from, invite link intact. You can accept an invite as a guest, but a guest session lives in one browser and lasts about a week — the same week its sandbox survives idleness; signing in makes the access permanent and carries any work you already did onto your account.',
                '3 — You land in the space. /<space>/studio is its project hub: every project in the space, plus ＋ New to start one.',
                '4 — Open a project and build. There is no Save button — every change is written as you make it, and anyone else in the same project sees it live.',
                '5 — Stuck? The ? button in the Studio (or Shift+?) opens the illustrated guides and the full shortcut list.'
            ] },
            'What an invite gives you is access to that one space, as an editor. You can open and edit its projects, create new ones, upload files, and use every tool in the Studio.',
            'What it does not give you is the space itself. Publishing (setting which project is live), renaming, changing the public link, making the space public or private, minting further invites, and deleting are the owner’s — see "Who owns a space". If you need one of those, ask whoever invited you; if the space has no owner at all, a di.iiii admin has to assign one first.',
            'Your own work is separate from all of this and always there: every visitor gets a private sandbox, and a signed-in account can create its own spaces. Being a collaborator in someone else’s space does not spend any of that.',
            'If the link says it is invalid or has expired, it is not you — invites last 7 days. Ask for a fresh one.'
        ],
        tags: ['invite', 'collaboration', 'onboarding', 'getting started', 'no install', 'editor', 'access', 'join', 'how to join', 'join a space', 'phone'],
        updated: '2026-11-09'
    },
    {
        id: 'accounts-of-our-own',
        category: 'Spaces & access',
        title: 'Signing in without Google, GitHub or Telegram',
        summary: 'di.iiii has its own accounts now: an email and a password, a link in your mail, or a plain username where there is no mail at all.',
        body: [
            'Until now every door into di.iiii belonged to somebody else — you signed in with Google, with GitHub, or with Telegram, which meant you had to already belong somewhere else first. There is a door of our own now.',
            { list: [
                '**An email and a password.** Register in the sign-in card. The password needs eight characters; there are no rules about capitals or digits, because those rules mostly produce worse passwords.',
                '**A link in your mail instead.** "Email me a link instead" sends a one-time sign-in link, good for fifteen minutes. Nothing to remember, nothing to type.',
                '**A username, where there is no mail.** An install running offline — a camp, a laptop in a room with no internet — can still make accounts. It comes with one honest limit: nobody can prove such an account is yours, so only an admin can get you back into it if the password goes.'
            ] },
            'Creating an account gives you an account and nothing else: no role, and no space. You are somebody, and then somebody invites you somewhere. That is deliberate, and it is the same rule the Telegram sign-in follows.',
            'A forgotten password is reset by a link in your mail, and the link works once. If the copy of di.iiii you are using cannot send mail, it says so rather than offering you a button that could never work.',
            'What we hold: your address, a display name, and a verifier for your password — not the password. It is hashed with scrypt, which is one-way; nobody at the studio can read your password, and neither can anyone who steals the database.'
        ],
        tags: ['account', 'sign in', 'register', 'password', 'email', 'offline', 'camp'],
        updated: '2026-09-11'
    },
    {
        id: 'sign-in-anywhere',
        category: 'Spaces & access',
        title: 'Sign in with Google or GitHub on any copy of di.iiii',
        summary: 'Your own install, a laptop on a festival wifi, a test copy: each one offers Google and GitHub through diiii.xyz, with nothing to set up.',
        body: [
            'Google and GitHub only send people back to addresses registered with them, so a copy of di.iiii running on your own machine could never offer them. Now every copy asks diiii.xyz, which is registered once, to check who you are, and then signs you in on its own.',
            { list: [
                '**Nothing to set up.** A new install, a test copy or a laptop offers the buttons as long as it can reach diiii.xyz.',
                '**Your account stays where you are.** diiii.xyz only confirms who you are; the copy you are using makes its own account and session for you.',
                '**Nobody can reuse it.** The confirmation works once, for two minutes, only on the copy that asked, and only in the browser that asked.',
                '**Offline, the buttons go away.** With no internet there is no Google either, so the page shows what still works: the owner at the machine, your earlier sign-in, a password account, an invite.'
            ] },
            'Telegram still signs you in on diiii.xyz only; bringing it to every copy is the next step.'
        ],
        tags: ['account', 'sign in', 'google', 'github', 'local', 'offline', 'install'],
        updated: '2026-09-28'
    },
    {
        id: 'terminal-sign-in',
        category: 'Spaces & access',
        title: 'Sign a terminal in, and sign it out',
        summary: 'di login shows a short code. Type it at /device, approve it, and that terminal acts as you, in your own spaces, until you end it.',
        body: [
            'If you work in a terminal — with the di command, or with Claude in a terminal — you can sign it in as yourself once. After that it does not send you to the browser for every space.',
            { list: [
                'In the terminal, run di login. It needs a di newer than 0.4.3: the released 0.4.3 answers “no such command: login”, so check yours with di --version first. It shows a code of eight letters, like BDFG-HJKL.',
                'In the browser, open /device. Sign in with your account if you are not already. Type the code yourself: it is never pre-filled, and no link carries it.',
                'Read what is asking: the name the terminal gave itself, when it asked and where from. Approve it only if you just started it yourself. If you did not, press Deny.',
                'The terminal then says who it is signed in as. If that is not you, run di logout.'
            ] },
            'A code works once, for ten minutes.',
            'A signed-in terminal acts as you in the spaces that are yours, and no further. It cannot open a space to the public, make an invite, delete a project or a space, change a space’s settings, or touch accounts and keys. Those stay in the browser, with you. Two of them, putting a project in the trash and four words for a machine to follow a space, the terminal may ask you for instead: see “Say yes to what your agents ask”.',
            'To end a terminal, run di logout in it, or open /device and press Revoke beside it under “Terminals signed in as you”. Signing out of the browser does not end it. A terminal nobody has used for 90 days ends by itself, and none lasts longer than a year.',
            'To bring ALL your spaces onto a machine, run di connect. It shows a code the same way; at /device you see the spaces you own or edit, all ticked, and press “Connect this machine”. The machine then follows each one. A space that is already on the machine with work the host does not have is skipped and named, never overwritten. The machine stays connected: spaces you get later are followed on its next check (di up, di connect --sync, or the autoupdate timer on Linux and Raspberry Pi). Your connected machines are listed at /device and in admin, each with Disconnect. di login ends by offering this with one Enter. di disconnect stops it all and deletes no work, and a machine with no login keeps working alone.'
        ],
        tags: ['terminal', 'cli', 'login', 'di login', 'di logout', 'di connect', 'di disconnect', 'sign in', 'token', 'claude', 'revoke', 'device'],
        updated: '2026-12-11'
    },
    {
        id: 'monitor-chats',
        category: 'Spaces & access',
        title: 'Steer your agent chats from the Monitor',
        summary: 'The Monitor’s Chats tab puts every chat’s question at the top with a tap to answer it, and shows the lead chat’s own screen live: read it, type to it, and watch the chats that run in the background.',
        body: [
            'Agent chats started with di-chat run in the background, with no window. The Chats tab of the Monitor (key 2) shows them on the computer they run on, in your own di at http://diiii.localhost/. The link http://diiii.localhost/admin#monitor-full/tab/chats opens it straight away, and the Monitor opens again on the tab you picked last.',
            { list: [
                'The lead chat’s screen is the chat itself, live. Click into it and type: every key goes to the chat, Esc and the arrows too, so its menus work.',
                'The box under it sends one line and Enter, the way you would type it.',
                'Every chat that asks you something, the lead or one in the background, is a row at the top of the tab: who asks, the question, one button per answer and Watch. A tap types your answer and the question into THAT chat, word for word; the top line counts the questions still open.',
                'Only a yes-or-no question gets Yes and No (“…, or wait?” gets Go on now and Wait, “now or later?” Now and Later). A question with choices or asked in words (which part, A or B) says so: Watch the chat and type your answer.',
                'A chat in a terminal window of yours that asks is listed there too; you answer it in its own window.',
                'Watch shows a background chat in the same place; what you type then goes to that chat. Back to the lead returns.',
                'Close chat (on a chat that is not working) asks once more, then closes it the way it closes itself, with /exit. A busy chat is not stopped.',
                'Pages the chats want you to see are listed with Show (Reload, Own window, Close). A page whose dev stack is stopped says so and offers Start it, never an empty frame.',
                'New chat starts one in the background, in a folder a chat already works in, and types its first message.',
                'If a terminal window of yours also shows a chat, it keeps its size and the Monitor draws the chat at that size.',
                'Only a chat named lead is the lead. With none, the tab says so and shows the chat that asks you; pick any other with Watch.',
                'Chats of yours that run in a terminal window outside tmux are listed under In your terminal, from the chat report: you read them here and type to them in their own window.',
                'At most 6 chats are watched at once; a new Watch ends the oldest one, which says why and offers Open again.'
            ] },
            'This works only in your own di, opened at its own address on the same computer: a di on the internet, another device or a page through a proxy cannot reach the chats, and the tab says so.'
        ],
        tags: ['monitor', 'chats', 'agents', 'lead chat', 'di-chat', 'terminal', 'orchestra', 'background'],
        updated: '2026-12-16'
    },
    {
        id: 'monitor-models',
        category: 'Spaces & access',
        title: 'Your models on Colab, from the Monitor',
        summary: 'The Monitor’s Models tab shows your models on your own Colab: which card each runs on, whether it runs, what it costs an hour, the units you have left, Start and Stop, and a box to try them.',
        body: [
            'The Models tab of the Monitor (key 9) sits beside Chats. It works in your own di on your own computer, at http://diiii.localhost/. Colab is for your own use, so nobody else sees this tab, and the keys stay on your main server.',
            { list: [
                'The strip at the top: units left on your Colab plan, units burning per hour right now, and when Colab was read.',
                'One block per card (T4, G4, L4, A100): Running, Starting or Stopped, its cost in units per hour, how many hours your units last at that rate, and how long a start takes.',
                'Start starts a model on use. Text and Code stop by themselves after 20 minutes without a request, so a forgotten model never burns your units. Stop stops it at once.',
                'Try (on a row) picks that model in the box on the right. Write your words and press Make it: a running model answers at once; a stopped one is started first, and your words wait and go by themselves when it runs.',
                'Picture, voice, speech to text and music show their card and state; their Start and Try come with the make-server, the next step. 3D is not set up yet.'
            ] },
            'A button that cannot do something says why in words under it, never a silent grey.'
        ],
        tags: ['monitor', 'models', 'colab', 'gpu', 'units', 'text', 'code', 'try'],
        updated: '2026-12-14'
    },
    {
        id: 'monitor-usage',
        category: 'Spaces & access',
        title: 'How your AI week goes, from the Monitor',
        summary: 'The Monitor’s Usage tab shows where each plan login stands in its week and where it is going: a week line with the safe pace and a forecast, day by day, weeks compared, a warning when a week runs over pace, every chat and helper on every machine, and your keys, Colab and credits.',
        body: [
            'The Usage tab of the Monitor (key 0) sits beside Models. It works in your own di on your own computer, at http://diiii.localhost/: chat titles and logins are yours alone, and the keys stay on your main server. It reads again every minute.',
            { list: [
                'The strip at the top, one block per plan login: how much of the week is used, On pace or Over pace, the safe pace now, the 5-hour window and when the week resets. A login with no reading this week says so, and why when its sign-in check fails.',
                'The week line: this week against the safe pace (even use until the reset), the weeks before it faint, and a dotted forecast at today’s speed. Pick the login and the week above it. Under it: used, safe pace, where it lands at today’s speed and if it goes like last week.',
                'Over pace lists the weeks that went more than 5 points above the safe line, from when. The status line under each chat says “over pace” beside its week meter by the same rule.',
                'Day by day: 14 days by hour, darker = more AI work, and a bar for the whole day. Weeks compared: each week’s shape, how much it used, and “reset moved” when a reset came early.',
                'Chats and helpers: every chat of the chosen week on every machine, with its login, machine, helpers, its share of the week, the share its helpers used, its model and when it was last active.'
            ] },
            'Share means tokens weighted by list price (Opus 5× Sonnet, output 5×, cache reads 0.1×): an estimate of what a chat cost the plan, since the plan’s own weights are not published. Each machine sends its numbers to the main server every 30 minutes; no message text leaves a machine.'
        ],
        tags: ['monitor', 'usage', 'limits', 'week', 'pace', 'forecast', 'chats', 'helpers', 'credits', 'logins'],
        updated: '2026-12-16'
    },
    {
        id: 'approve-tap',
        category: 'Spaces & access',
        title: 'Say yes to what your agents ask',
        summary: 'A signed-in terminal may not open a door alone. For a few steps it can ask you instead: the step waits at /yes until you say yes or no.',
        body: [
            'A terminal you signed in with di login acts as you, but some steps it may not take alone. For two of them it can ask you instead of stopping: putting a project in the trash, and making the four words another machine types to follow one of your spaces.',
            { list: [
                'The terminal asks. The step does not run; it waits for you.',
                'Open /yes in a browser where you are signed in, on your desk or your phone. Each waiting step says what happens, where, how to undo it, why the terminal asked and which terminal asked.',
                'Press “Yes, do it” and it runs as you, at that moment. Press “No” and nothing runs. With no answer in an hour it ends as a no.',
                'The terminal learns your answer by itself. Four words go only to the terminal that asked, once, and are not kept anywhere.'
            ] },
            'Only you can answer your own terminals’ asks: never another person, never a key or a token, never the terminal itself. A yes needs you signed in yourself on that browser. Your right is checked again when you say yes: if the space is no longer yours, nothing runs. If you end the terminal before you answer, its asks end too.',
            'To undo: a project in the trash comes back from the space’s trash within 30 days. A machine that follows your space stops from its own sync light: Stop following. Nothing is deleted.',
            'Up to ten asks can wait for you at a time. A notice on your phone in di.net is not there yet; for now, open /yes.'
        ],
        tags: ['yes', 'approve', 'ask', 'agent', 'terminal', 'di login', 'trash', 'four words', 'join code', 'follow', 'claude'],
        updated: '2026-12-11'
    },
    {
        id: 'public-page-node',
        category: 'Editing',
        title: 'The Public page window',
        summary: 'Set what a visitor to your published page gets — from inside the node editor, without owning the space.',
        body: [
            'Every project has a public face: the page a stranger sees when they open its address. The Public page window is where you decide what that face is, and it sits in the node editor with everything else rather than in a separate settings screen.',
            { list: [
                'What a visitor gets — the 3D room they can walk in, or the code view your project builds.',
                'What is IN that room — everything the project holds. Nodes you placed and objects you made both stand in it, exactly as they do in the node editor\u2019s own viewport. A project built entirely out of nodes publishes as the room those nodes make; it is no longer an empty page.',
                'Headset entry — whether the page offers AR, VR, or neither.',
                'Camera and microphone — off by default. Turning it on stops the page being sandboxed from the site, so only do it for a page that genuinely needs a live camera.',
                'The address — the link itself, with a copy button.'
            ] },
            'All four are settings on the project, so anyone who can edit the project can change them — including a collaborator who joined by invite. They save as you click, like every other edit, and undo works on them.',
            'What the window does not offer is the space-level half: making the space public, or choosing which project the space shows at its short address. Those belong to whoever owns the space. Rather than show you buttons that would refuse, the window tells you in a sentence where the space currently stands — live, showing a different project, or private — so you know whether anyone can actually reach what you just set.',
            'The window is a node like any other: it can be closed, minimized, moved, and it lives in the project it belongs to.'
        ],
        tags: ['publish', 'public', 'share', 'link', 'visitor', 'raw', 'node', 'entry view', 'xr'],
        updated: '2026-08-22'
    },
    {
        id: 'deleting-someones-work',
        category: 'Editing',
        title: 'Delete asks first',
        summary: 'Delete and Backspace now ask before they take anything, and say when the thing was made by somebody else.',
        body: [
            'Pressing Delete or Backspace no longer removes the selected object straight away. A small panel appears naming what is about to go — the object\u2019s name, or how many there are — with Cancel and Delete. Enter deletes, Escape cancels, clicking outside cancels, and cancelling leaves everything exactly as it was.',
            'If what you selected was made by somebody else, the panel says so and names them. It is a warning, not a lock: you can still delete it. The reason for the warning is that undo is yours alone — it reverts only your own last change — so the person whose work you delete has nothing to undo. On a space several people share, that is the one edit that cannot be taken back from the other side.',
            'Anything made before this existed has no maker recorded, so it is nobody\u2019s in particular and the panel simply asks the plain question.',
            'This applies everywhere the keyboard can delete: Studio\u2019s viewport, the node editor\u2019s canvas for both nodes and objects, and the Delete button on a phone. The buttons are full-size touch targets, and on a phone the panel sits at the bottom of the screen where your thumb already is.'
        ],
        tags: ['delete', 'backspace', 'undo', 'collaboration', 'shared space', 'safety', 'editing'],
        updated: '2026-08-24'
    },
    {
        id: 'text-window',
        category: 'Editing',
        title: 'Writing on a Text window',
        summary: 'A Text window is a note you can type straight into — unless something is wired to it.',
        body: [
            'A Text window holds writing: a title for a canvas, instructions for whoever opens the project next, a list you are still working out. Click into it and type. What you write saves as you go, the same way every other edit does, and undo works on it.',
            'Anyone who can edit the project can write in one, including a collaborator who arrived by invite. If two of you are in the project at once you will see each other\'s changes.',
            'One case is different. A Text window\'s content can be fed by another node — wired in, like a colour is wired into a scene. When it is, the window shows the text but will not let you type, and says so: the value belongs to the node upstream, and anything typed here would be replaced the moment that node changed. Unplug the wire and the window becomes writable again.',
            'The window is a node like any other: close it, minimize it to a bar, move it, or open it up from the graph card that carries the same name.'
        ],
        tags: ['text', 'note', 'writing', 'window', 'node', 'raw', 'board', 'editing'],
        updated: '2026-08-21'
    },
    {
        id: 'list-window',
        category: 'Editing',
        title: 'The List window',
        summary: 'A list you actually maintain — add, edit, delete, reorder, and move a line from one group to another.',
        body: [
            'A List window holds a list with headings: what a project needs, what it would be nice to have, what is already done. It is the alternative to keeping a list as written text, where moving one line from one heading to another means retyping two paragraphs and hoping nothing was lost on the way.',
            { list: [
                'Type in a line to change it. A long line wraps instead of being cut off.',
                '⋯ beside a line opens what you can do with it: move it up or down inside its own heading, move it to a different heading, or remove it (×).',
                'Alt+↑ and Alt+↓ move the line you are typing in without opening ⋯.',
                '+ Add puts a new line under the heading you pressed it on.'
            ] },
            'The headings are yours. Type in one to rename it — every line under it comes along, so nothing is stranded. “+ Add a group” makes another. Removing a heading never removes work: its lines move to the first heading rather than disappearing with it.',
            'Everything saves as you go, undo works on all of it, and anyone who can edit the project can maintain the list — including a collaborator who arrived by invite. If two of you have it open you will see each other working.',
            'The window is a node like any other: close it, minimize it to a bar, move it, or open it from its graph card. On a computer it opens docked on the right at full height, so the whole list is readable and the cards stay in view beside it; on a phone it opens over the canvas.',
            'You do not have to open it to read it: the List’s card on the canvas shows its lines under their headings, and a Text card shows its first lines. A long list ends in “+ N more”.',
            'Its card gives the list out on two joints: Rows (the lines, one per line, heading by heading) and Count. Wire Rows into a Text or a Scene’s Title to show the list somewhere else.'
        ],
        tags: ['list', 'checklist', 'window', 'node', 'raw', 'editing', 'groups', 'todo', 'card', 'docked'],
        updated: '2026-10-02'
    },
    {
        id: 'calendar-card',
        category: 'Editing',
        title: 'The Calendar card',
        summary: 'A month you work in on its card: add, move, edit and delete events where you see them.',
        body: [
            'A Calendar is a card on the Nodes canvas that holds your events. You work in it on the card itself, at the zoom where you can read it; nothing opens over the canvas.',
            { list: [
                'Click a day to pick it, then + (or double-click the day) to add an event there. Type its name; Enter or Done closes it.',
                'Click an event to edit it under the month: its name, day, start and end time, layer and a note. Delete removes it.',
                'Drag an event onto another day to move it.',
                '‹ and › step through the months; Today comes back to this month.'
            ] },
            'Every change is one step: undo takes back the last add, move, edit or delete, and anyone who can edit the project sees it.',
            'Its card gives the events out on two joints: Events (every event, one per line, in date order) and Next (the first one from today on). Wire them into a Text or another card to use them somewhere else.',
            'Zoomed out, the card reads as its coming events instead of the month, so it never turns into an empty box. Double-click its title, or Open, to have the same calendar fill the canvas.',
            'The events live in the project. A copy to and from Google Calendar is not built yet.'
        ],
        tags: ['calendar', 'events', 'plan', 'schedule', 'node', 'raw', 'editing', 'card', 'month'],
        updated: '2026-12-17'
    },
    {
        id: 'free-spaces',
        category: 'Spaces & access',
        title: '3 free spaces per account',
        summary: 'Every signed-in account can create up to 3 spaces for free.',
        body: [
            'Sign in with GitHub or Google and you can create up to 3 of your own spaces at no cost.',
            'The limit counts only spaces you created (own). Spaces an admin shares with you do not count against your 3.',
            'When you reach the limit the create button shows “Space limit reached” — delete a space you no longer need to make room.',
            'Admins and unrestricted accounts are exempt and can create unlimited spaces.'
        ],
        tags: ['spaces', 'quota', 'account'],
        updated: '2026-06-26'
    },
    {
        id: 'ai-connection',
        category: 'Spaces & access',
        title: 'Connect your own Claude API key',
        summary: 'Every signed-in account can store its own Claude API key against the account — encrypted, never shared with other users.',
        body: [
            'Open the account menu (bottom-right avatar) while signed in and paste a Claude API key under "Claude API key." It is encrypted at rest and stored per account — no one else, including admins, can read it back once saved.',
            'The panel shows "Connected — ····XXXX" (the last 4 characters, as a hint that it is the right key) once saved, with a Disconnect button to remove it.',
            'Your key powers the Claude agent node (see "Chat with Claude"): the server uses it on your behalf for your own chats; the key itself never reaches the browser or other users.',
            'An answer paid through your key shows what it cost, in small type under it: how many tokens went in and how many came out. An answer from the model on this machine shows nothing there, because it does not count and does not charge.',
            'Guest sessions cannot connect a key — sign in with GitHub or Google first.'
        ],
        tags: ['ai', 'claude', 'integrations', 'account', 'api key'],
        updated: '2026-09-28'
    },
    {
        id: 'claude-chat-node',
        category: 'Editing',
        title: 'Chat with Claude',
        summary: 'Place an agent node on the canvas and chat while you work — with the Claude on this machine, with your own API key, or, with no internet at all, with a model on the box.',
        body: [
            'Add an agent node from the palette. It opens as a chat window: type, and Claude answers in a live stream, right there on the canvas. Conversations are saved to your account — reopen the node and the chat is still there.',
            'On your own machine — meaning a di.iiii you run locally (`di up` in its ordinary mode, or the dev server), not the hosted site and not the docker container, which cannot see programs on the host — if Claude Code is installed and logged in (a Claude Pro/Max subscription), the node just works — no API key at all: di.iiii talks to your local Claude, and conversations continue across sessions. Otherwise it runs on the Claude API key connected to your account, and the node itself asks for it: paste the key straight into the panel (or sign in first, if you are a guest) — no detour through settings. Keys stay on the server: the browser never talks to Anthropic directly, and nobody else can use yours.',
            'No internet at all — a festival, a venue with power and nothing else? Run `di keeper get` once, while you still have wifi: it fetches a small model (granite-4.0-h-1b, about 900 MB, Apache-2.0) and the llama.cpp build that runs it, onto your own machine. After that the node answers from that model when no key is connected, and switches to it mid-conversation when Claude cannot be reached. The panel names the model that answered. If you would rather run your own model, point LLM_BASE_URL in ~/.di/di.env at any llama.cpp, LM Studio or Ollama server instead — di.iiii asks whatever is named there.',
            'The keeper is deliberately small. It answers a question in a couple of seconds on a laptop with no GPU, and it knows nothing about your spaces or about di.iiii itself — it is the model that is THERE, not the model that writes your show.',
            { list: [
                'Each agent node holds its own conversation — place several for parallel topics.',
                'Replies stream token by token; usage (tokens in/out) is recorded per turn on your account.',
                'With a key connected, costs go to your own Anthropic account, with a per-reply cap and a rate limit as guardrails. A local Claude runs on its subscription, and a model on the box costs nothing and needs no key — it costs the machine instead, so a small model on a laptop is slow rather than free.'
            ] }
        ],
        tags: ['ai', 'claude', 'chat', 'raw', 'agent', 'node', 'local', 'offline', 'keeper'],
        updated: '2026-09-11'
    },
    {
        id: 'publishing',
        category: 'Spaces & access',
        title: 'Publishing & public spaces',
        summary: 'Make a project live and decide who can see it — right from your Spaces page.',
        body: [
            'Each space has its own address at /<space>. Mark the space Public and anyone can open it without signing in; set a project live and that project is what they see there.',
            'If you own the space you do all of this yourself on the Spaces page (/studio): Rename, Public/Private, Link project, GitHub sync, and Delete sit on each of your space cards. No admin needed.',
            'Public spaces show their live link right on the card (and in the editor’s Spaces panel) with one-click Copy — that link is what visitors open. Public spaces you can’t edit are marked “View live”, and clicking their card takes you straight to the live view — one click, no login wall.',
            'A few spaces share their address with a piece that is part of diiii.xyz itself — /wcc is the WCC exhibition’s own landing page, and the wcc SPACE, with its eleven artist projects, lives one step deeper. Where that happens, the space card no longer points at the piece: its picture, its live frame and its Live link all open the space’s published project, so the card is always a door to the space it names. The piece keeps its own address; nothing about /wcc itself changed. On an offline copy of di.iiii, where those pieces are left out to keep the download small, such a card used to say “not in this copy” even though every project it holds was sitting on the machine — now it opens them.',
            'Live space cards on the Spaces page also show a live preview — a real miniature of the published project, streamed from the live route and always up to date. Previews only load while their card is on screen, so a long spaces list stays fast.',
            'Owners manage the card preview from the Preview button on the card: keep the live miniature or upload a custom cover image (Replace image / Use live preview to switch back anytime). A cover image also works on spaces that aren’t public yet.',
            'One line for visitors (Manage on the card): say in one line, up to 160 characters, what is in the space. It shows under the space’s name on its card, and it is what a link to the space says when it is shared in a chat or found by a search engine. Empty clears it.',
            'The editor’s Spaces panel has the same self-serve Make Public / Make Private toggle as the Spaces page.',
            'Publishing (which project is live) and visibility (Public/Private) are independent choices — linking a project does not automatically make the space public.',
            'A public space also shares every project individually at /<space>/p/<project-id> — the same no-login viewer as the live route, without touching the published pointer. Handy for one-pagers, drafts, and projects that live next to the main one. Like the live route, these carry no toolbar of ours — nothing floats over your design; hop between a space’s projects from the Studio Projects window.',
            'A published-but-private space shows a login wall to visitors instead of the project. The editor’s Share window and the space card both tell you when that’s the case and offer a one-click “Make space public” right there — no hunting for the toggle.',
            'Opening an editor URL (like /<space>/studio) with an account that isn’t scoped to that space no longer dead-ends: if the space is public you are taken to its live view; only private spaces show the access-restricted screen.',
            'Every public space carries a small “Made with di.iiii” mark in the bottom-left corner, so visitors who like what they see have a way in. At rest it is just the ◈ — the page is yours, and nothing of di.iiii’s should sit on top of your work; point at it (or reach it with the keyboard) and it opens into the full “Made with di.iiii — build yours” link. It never appears on hub-card preview thumbnails, and it stays out of di.iiii’s own front space — there it would only be a link back to the room you are already standing in.',
            'Spaces and individual projects can each get a clean public link (a slug) that’s independent of their internal id — e.g. /wcc/artistplace instead of a longer id-based path. Set it from the admin console → Spaces and users (“Edit public link” next to Rename); old id-based links keep working forever, they’re never replaced.',
            'Published code pages can use the visitor’s camera, microphone and motion sensors — but only if the project opts in by setting deviceAccess: true in its presentation state (repo-synced pages set it in their di-space manifest). Opted-in pages run without the usual origin isolation, so reserve it for pages you author yourself; everything else stays fully sandboxed. The visitor still gets the normal browser permission prompt either way.',
            'Opting into deviceAccess also gives the page real, persistent localStorage and sessionStorage — what it saves survives reloads and is shared with the space’s other opted-in pages on the same device, which is how one page can leave something for a sibling to find. Fully sandboxed pages keep an in-memory stand-in instead: calls succeed, but nothing outlives the visit.',
            'Published code pages can read the URL’s query string — /<space>/<slug>?just=bkyi — through window.diiPageQuery (already parsed for you as window.diiPageParams). A published page is rendered inside a frame with no URL of its own, so location.search there is always empty; read new URLSearchParams(window.diiPageQuery || location.search) and the same code keeps working when you open the file locally. This is what lets one published page hand over to another with state — “open the field, on the core I just made”.',
            'A code page can bring its own loading picture. Put a file called loading.html beside index.html in the Files window (HTML and CSS, up to 64 KB, pictures inside the file): visitors see it instead of the black loading screen until the page is there, 8 seconds at most. It runs in a locked frame, so scripts and links in it do nothing. Give it a <meta name="theme-color" content="#cacaca"> with your background colour, so the first moment is not black. It shows on ?embed=1 links too, but not on preview cards. If the page is synced from a repo, keep loading.html in the repo and in the manifest’s include list: a sync replaces all the files.',
            'Add ?embed=1 to any published link and the viewer becomes glass: no dark shell of its own, no “Made with di.iiii” badge, no Walk/Fly button, no loading screen. That changes only what the viewer draws. It does not let another website show the link in a frame: diiii.xyz and dev.diiii.xyz send a frame-ancestors rule that admits only di.iiii itself and the studio’s own tools, so an iframe on any other site stays empty. To show a space to others, share its link.'
        ],
        tags: ['publish', 'public', 'sharing', 'owner', 'live link', 'slug', 'custom link', 'camera', 'device access', 'query', 'url parameters', 'embed', 'iframe', 'transparent', 'storage', 'localstorage', 'space card', 'wcc'],
        updated: '2026-12-25'
    },
    {
        id: 'invite-links',
        category: 'Spaces & access',
        title: 'Invite links: share a private space',
        summary: 'Owners mint invite links that let anyone — even guests — step into a private space. No admin needed.',
        body: [
            'Every space card on the Spaces page (/studio) has an Invite button for spaces you own. One click mints a fresh invite link and copies it — send it to whoever you want in the space.',
            'Opening the link grants access on arrival: the recipient lands straight in the space, whether they are signed in or just a guest. Guests keep the access with their guest session (about 30 days); signing in later carries it onto their account along with their sandbox.',
            'An invite grants access to that one space only — it does not make anyone an owner, and invited people cannot mint further invites or manage the space.',
            'To stop a link before its week is up, open Manage on the space card and choose Invite links: each link says when it was made, how often it has been used and until when it works, and Revoke stops it at once. Revoking closes the door for anyone new; people who already joined through that link keep their access.',
            'Each link is valid for 7 days and works for any number of people until it expires. Minting again gives a new link; the old one keeps working until its own expiry.',
            'Invalid or expired links show a clear message on the access screen — ask the owner for a fresh one.'
        ],
        tags: ['invite', 'sharing', 'collaboration', 'access', 'owner'],
        updated: '2026-09-28'
    },
    {
        id: 'space-own-domain',
        category: 'Spaces & access',
        title: 'Your space on your own domain',
        summary: 'Type a domain you own into the space, add one DNS record, and that domain shows your space. You keep editing on di.iiii.',
        body: [
            'Open Manage on your space card on the Spaces page (/studio) and choose Own domain. Type the domain, for example yokozo.xyz, and press Add domain. Only the space\'s owner (or an admin) can do this, and only for a public space.',
            'The panel then shows the record to add at the company that runs your domain\'s DNS: a CNAME pointing your domain at domains.diiii.xyz, and sometimes a TXT record that proves the domain is yours. A bare domain (yokozo.xyz rather than www.yokozo.xyz) needs a DNS provider that can flatten a CNAME at the root, such as Cloudflare.',
            'Nothing else is needed. di.iiii checks every two minutes and switches the domain on by itself once the record is in place and the certificate is issued; Check now asks straight away. A domain that never gets its record is let go after 7 days, so nobody can hold someone else\'s name.',
            'Once it is live, yourdomain.com shows the space and yourdomain.com/<project> shows that project, exactly as on di.iiii, with your domain staying in the address bar. It is the same space, not a copy: what you change on di.iiii shows on your domain at once.',
            'Editing stays on di.iiii. Opening the editor, the admin page or sign-in on your domain takes you to the same place on di.iiii, where your session lives.',
            'Add www.yourdomain.com as a second domain if you want both. Remove takes a domain off the space at once. A space can have up to 3 domains.',
            'Once a domain is live, Copy link and the share buttons for a public space or one of its projects give the address on your domain (yourdomain.com/<project>) instead of the di.iiii one; the di.iiii addresses keep working, and editor links stay on di.iiii.'
        ],
        tags: ['domain', 'custom domain', 'own domain', 'dns', 'publishing', 'owner', 'spaces'],
        updated: '2026-10-07'
    },
    {
        id: 'space-ownership',
        category: 'Spaces & access',
        title: 'Who owns a space, and how to hand one over',
        summary: 'Every space should have an owner — they manage it without needing an admin. Admins can assign or release ownership at any time.',
        body: [
            'The owner of a space is whoever created it. Ownership is what makes a space self-service: the owner publishes, mints invites, renames, changes the public link, and can delete it — none of which needs an admin.',
            'A space can also have no owner. That happens when it was provisioned over the API rather than created in the browser — every space linked to a GitHub repo starts this way. Such a space works normally, but every management action in it falls to a di.iiii admin, which quietly makes one person the bottleneck.',
            'Admins assign the owner in the admin console → Spaces and users → pick the space → Owner & access. The panel names the current owner, or says plainly that there is none. "Make owner" hands the space over and grants that account access in the same move; clicking it again on the current owner releases the space back to di.iiii.',
            'Only admins can change ownership — an owner cannot give their own space away. Granting access is a separate, smaller thing: it lets someone into the space without making them its owner (that is also what an invite link does).'
        ],
        tags: ['owner', 'ownership', 'access', 'admin', 'handover', 'collaboration', 'spaces'],
        updated: '2026-08-19'
    },
    {
        id: 'studio-basics',
        category: 'Editing',
        title: 'Studio editor basics',
        summary: 'Add objects, arrange them, and tune the scene.',
        body: [
            'Every page and every Studio view has its own name in the browser tab — the project, then Studio, then the space, then di.iiii — so several open tabs are told apart, and a screen reader announces the right page.',
            'Open the Studio, pick or create a project, and start building. A new project opens bare — the bar, the room, Create and a hint — and the rest arrives with the first thing you place (see “A project grows one layer at a time”).',
            { list: [
                'Five windows, one per job: Create (shapes, lights, and one Files library — imports, Google Drive, Commons), Objects (the object tree, and editing whatever is selected), Scene (settings for the whole 3D scene), Share (publish, export, activity), Code (HTML/CSS/JS files + the 3D↔code viewport toggle).',
                'A sixth, space-level window — Projects — lists every project in the space: click to switch, ＋ New to create, hover a row to rename or delete (the live project is badged; deleting it clears the published pointer). No more hub round-trips to hop between projects.',
                'Every file — uploaded, from Google Drive, or from the Commons — sits in the Create window’s Files list with + Add to place it in the scene, badges for where it is used and for public sharing, and × to delete. PDFs import as images, one per page.',
                'Drag to position; edit the selected object in the Objects window — the defaults for the whole scene live in the Scene window.',
                'Light environment (Scene window): every version of the space is a row with its haze, ambient, exposure, bloom and surfaces. Try draws the view with that version’s light and writes nothing (Back returns); Take writes it to this project as one step, and Undo takes it back. Lamps are never carried.',
                'In the Objects tree: double-click any object to rename it, and use the per-row circle (show/hide) and square (lock/unlock) toggles — hidden objects disappear from the scene; a locked one leaves the selection and cannot be picked or moved until it is unlocked.',
                'The Objects list counts everything the scene shows. Things made in Nodes, in a template or in a page layer stand in the list too, marked with their kind; a Geo among them opens in Studio when you click it, the others have an Edit in Nodes button beside them.',
                'Duplicate (Shift+D copies and starts moving the copy at once — Esc leaves it in place; Ctrl+D copies in place) and copy/paste (Ctrl+C / Ctrl+V) carry whole hierarchies — duplicating a group brings all of its children along, and copy works on multi-selections.',
                'Drag an Objects-tree row onto a group to nest it (its position in the scene is kept), onto another object to make them siblings, or onto empty list space to move it back to the root.',
                'Drop files straight onto the viewport — from your computer or from the Create window’s Files list — and they land in the scene at the point under your cursor.',
                'Hold Ctrl while dragging a gizmo or during G/R/S to snap: 0.5-unit moves, 15° rotations, 0.1 scale steps; Ctrl+Shift snaps to a tenth (5 cm, 1.5°, 0.01). Shift+X / Y / Z during G/R/S keeps a plane — Shift+Y slides an object along the floor without lifting it. Or type an exact value mid-operation (R, Y, then 45 = 45° about the world Y; R 90 turns around the view; S then 2 = double size). Alt+G / Alt+R / Alt+S put the selection back to the origin / no rotation / size 1. The Inspector reads rotation in degrees. Rotating or scaling a multi-selection with G/R/S turns the whole arrangement around its shared center.',
                'Eight primitive shapes — box, sphere, cone, cylinder, plane, torus, capsule, ring — all take materials: one-click Presets (Matte, Metal, Glass, Glow — Glow uses the object’s own colour), any imported image as a Texture, and fine Roughness / Metalness / Emissive controls in the Appearance section.',
                'Videos can play sound: untick Muted and set Volume in the video’s Media section. Sound starts after the visitor’s first click or keypress (browser autoplay rules) — this works in the editor and on published pages.',
                'Text objects have full type controls: six 2D font choices with weight, italic, and alignment; and for 3D text, four sculpted typefaces (Helvetiker, Helvetiker Bold, Optimer, Gentilis) with depth and bevel shaping.',
                '3D models import as .glb/.gltf (including Draco-, Meshopt-, and KTX2-compressed exports), .obj (+.mtl via the Materials picker), .stl, and .fbx. Models with embedded animation clips play them automatically — pick a specific clip, toggle “Play animations”, or set “Animation speed” in the model’s Media section; rigged/skinned characters animate correctly.',
                'Import an .hdr/.exr panorama and pick it as the Environment map in the Scene window — image-based lighting and reflections apply in the editor and on published pages (this is what makes Metal and Glass presets shine).',
                'Keyframe animation (Timeline, Objects window): move the playhead, pose the object, press ● Key — two keys make motion. Keys capture position, rotation, scale, and opacity; drag a key diamond to retime it, click to jump, ▶ previews right in the editor, and Duration/Loop shape the cycle. Timelines play automatically on published pages and replace the default idle motion. Every key edit is a normal undo step.',
                'Select and lock: click picks one, Shift+click adds, A selects all and Alt+A (or Esc) none. Click a beam and you get its lamp; a lamp body in front of a beam wins. A locked object is never picked — the click goes through, and with only locked things under the pointer the selection clears. The Select tool (or B for one box) draws a box: a plain drag replaces the selection, Shift adds, Ctrl removes; locked and hidden objects never enter. L locks the selection and Alt+L unlocks everything (our own keys — Blender has no lock key), one Ctrl+Z puts it back. You can also lock with the Lock button in the Inspector, the padlock on an outliner row, or Lock the hall in the Objects window; whichever you use, the locked object leaves the selection. To deselect: click or tap empty floor, or press Escape (Alt+A clears everything). A right-drag pans and never deselects; one B box ends with its drag or with a click; Enter or Escape in a number field hands the keys back to the room.',
                'Undo / redo with Ctrl+Z / Ctrl+Y, or the Undo and Redo buttons in the Studio bar (the phone has them in its top bar too; a button is grey when there is nothing to undo or redo). They revert only your own last change (a slider drag or a typing burst counts as one step), so working alongside collaborators is safe: their edits are never rolled back by your undo. Next to them a line says Saved 14:32, Saving… or Not saved.',
                'History (Objects window, collapsed at the bottom): a Photoshop-style list of your session’s steps — click any step to jump back or forward to it, or “Session start” to rewind everything. Jumping is just batched undo/redo, so it is equally collaborator-safe.',
                'Your panel layout is fully remembered — open panels, positions, resized dimensions, and collapsed headers all restore next visit; shrinking the browser window pulls stranded panels back into view. Arrange → Reset returns everything to the default layout.',
                'Lost? The ? button (or Shift+?) opens the visual help: four illustrated guides — Move, Build, Edit, Share — plus the full keyboard-shortcut reference on its Shortcuts tab. On a guest’s very first visit a small coach pill walks through the three moves that matter — select something, add something, open Share — each hint completing itself the moment you do it. In an empty project it starts with “Add something”, then “Tap it”.',
                'Preview (the Display row, right beside ?) opens this project in a new tab the way a visitor sees it, at its own address (/space/name), whether or not it is the space’s live project. View live, in the same row, opens the whole space and only appears on the live project.',
                'On a phone, Studio switches to a touch layout: the five windows become a bottom bar, each opening as a swipe-friendly sheet over the full-screen viewport, with back and Edit-mode buttons up top. The desktop floating-panel layout is unchanged.',
                'If the browser ever drops the 3D graphics context (a GPU hiccup — the scene freezes or goes black), the viewport now recovers on its own; if it can’t, a “Restore 3D view” button appears instead of a dead canvas. The same safety net covers published pages.'
            ] }
        ],
        tags: ['studio', 'editor', 'basics'],
        updated: '2026-10-29'
    },
    {
        id: 'studio-content-model',
        category: 'Editing',
        title: 'How content flows',
        summary: 'One library of files feeds the objects in the scene and the code view — how Studio fits together.',
        body: [
            'Everything you manage in Studio is one of three things: files (imported bytes), objects (what stands in the scene), and code (HTML/CSS/JS rendered in the Code view).',
            { list: [
                'Files: the Create window lists every file in one place — uploads, Google Drive imports, and Commons pulls. Each row shows where it lives (project / space), a “placed ×N” badge when objects use it, and “public” when it is shared to the commons.',
                'Files are stored by content: re-importing a file the project already has (same bytes, any name) skips the upload and finishes instantly, and identical files across a space’s projects are stored only once.',
                '+ Add places a file into the scene as an object. Deleting a file warns you when objects still use it — in this project or in other projects of the space.',
                'Code: the Code window edits HTML/CSS/JS files stored inside the project. A project that holds a page and no scene opens with the viewport on the page and shows page tools only: Share, Code and Projects, with no 3D windows, no View | Edit, no Navigate, Walk or Fly and no axis ball over the page. One button, Add a scene (in the tools panel on a desk, in the bottom bar on a phone), brings every 3D tool back with Create open; ⚒ All tools keeps the full screen on every project. The toggle at its top, Scene or Code view, switches the viewport either way, and the “Project file” picker inserts any file’s URL straight into your code.',
                'The code box is a real code editor: line numbers, colours for HTML, CSS and JavaScript, find (Ctrl or Cmd + F), and Tab indents. To move on with the keyboard, press Esc, then Tab. If you prefer a plain box, choose “Use a plain text box” under the editor; the choice is remembered.',
                'Code tabs: the small x on a tab (or Delete on the focused tab) only closes the tab; the file stays in your project, and “Closed tabs” under the row opens it again. To remove a file, choose “Delete file”: it asks first, and Undo brings the file back for 10 seconds. Adding files or a zip to a project that has files asks once: Cancel, Replace all or Add them. The file that visitors see first is marked “opens first” (index.html, else the first .html file); renaming it asks before it stops being the start page.',
                'Add files brings in single files and .zip archives together, Add folder a whole folder. If the project already has files, it asks whether to add the new ones to yours or replace yours; either can be undone for 10 seconds. A zip that cannot be read says why, and files the Code window cannot hold are listed as left out.',
                'Instead of local files, the Code window can embed an external site: “Use a web address” in a new project, or Embed external URL at the bottom.',
                'Share controls what visitors see: the public entry view (the scene or the code) and the live route are set in the Share window.'
            ] }
        ],
        tags: ['studio', 'files', 'assets', 'code', 'content'],
        updated: '2026-10-29'
    },
    {
        id: 'studio-inside-a-geo',
        category: 'Editing',
        title: 'Studio inside a Geo',
        summary: 'Open a Geo made in Nodes in Studio: Create puts things into it, Objects lists what stands in it, and Nodes sees every change live.',
        body: [
            'A Geo is the place you build in Nodes. Studio can stand inside one, and then it edits what stands there — the same things Nodes shows, in the same project, written the same way Nodes writes them. Nothing is copied: move a box in Studio and it has moved in Nodes.',
            { list: [
                'Getting in: on a Geo card in Nodes, the small ↗ in its header opens Studio inside that Geo. Standing inside a Geo in Nodes, the ⋯ menu has “Open … in Studio” (the easier tap on a phone). In Studio, the Geo menu at the top of the Create window lists the project’s Geos — “Whole room” is Studio as it always was — and “+ Geo” makes a new, empty Geo and steps into it.',
                'The address says where you are: the project’s Studio address with ?geo= and the Geo’s id. Share or bookmark it and it opens inside the same Geo. The plain address still opens the whole room.',
                'Create inside a Geo offers what exists as a node: box, sphere, cone, cylinder, plane, torus and the Point lamp, and files — a model, a video or a sound — from Import or the Files list. Each lands inside the Geo, as a card on the Geo’s own canvas in Nodes.',
                'Objects lists what stands directly in the Geo. Select one there or in the room; in Edit mode the gizmo moves, turns and scales it, and the inspector edits its position, rotation, scale, colour and its other plain values. Double-click a row to rename it. Delete removes it, with what stands inside it, and undo brings it back.',
                'The room shows the Geo’s inside, as Nodes does after ›: positions are the Geo’s own, so a thing at 0,0,0 stands at the Geo’s centre wherever the Geo itself stands.',
                'In the whole room, Studio now also draws what Nodes made — every Geo with what stands in it, where Nodes draws it. There it is to look at; step into the Geo to change it.'
            ] },
            'Limits, plainly: Studio’s own objects (text, groups, portals, images, the spot, directional and ambient lights) cannot stand inside a Geo yet — Create inside a Geo leaves them out and says so if one is dropped in. Grouping, duplicating and copy/paste are for Studio’s objects and are off inside a Geo. The whole room keeps Studio’s own sky and lights; a Scene node’s sky or an Environment node’s light show in Nodes only. Nodes inside a Geo that are wiring, not things (a Time, a Math), stay a Nodes matter and are not listed.'
        ],
        tags: ['studio', 'geo', 'nodes', 'raw', 'container', 'editing'],
        updated: '2026-10-02'
    },
    {
        id: 'laser-test',
        category: 'Editing',
        title: 'Laser test: how far a laser throws',
        summary: 'The SCENES window\'s Laser test draws each laser unit\'s whole scan field as a square on the walls, with its width, height and distance in metres, so you see the throw before you stand in the hall.',
        body: [
            'In the Studio, a project with laser lines shows a Laser test button in the SCENES window. While it is on, every laser unit draws the whole of its scan field as a white square where it lands on the room\'s surfaces, and one label says how big it is: width × height in metres, measured between the four corners where they land, then the distance from the unit to the middle of the square. It is a work tool: nothing is written to the project, and turning it off leaves no trace.',
            'A unit is the lines that belong together: the LaserCube\'s lines share one name up to the last letter. The square starts at the middle of their origins and points where they point on average, and its size is the unit\'s scan field. That field is the half-angle the maker publishes. Where nothing is published it is an assumption, and the project\'s fixture record says so: the LaserCube\'s is read from its ">37°" and the 40 W unit has no published figure, so check both against the unit\'s own menu on site. A corner that finds no wall in reach is left open and the label says so.',
            'In the 3D view a laser line is drawn with a white core and a coloured halo, as a real beam looks in haze: the core stays thin at any distance and the halo keeps the line\'s colour, so a fan of 36 lines is still 36 lines at 5, 10 or 20 m.',
            'To place a unit by hand, Alt+click any one of its lines (or select a line and press Shift+G) to select every line of the unit, then move it with the usual G or the gizmo. The square and its label follow when you let go.',
        ],
        tags: ['studio', 'laser', 'lighting', 'scenes', 'throw', 'previs'],
        updated: '2026-10-20'
    },
    {
        id: 'scenes-that-show-themselves',
        category: 'Editing',
        title: 'Scenes that show themselves',
        summary: 'worldState settings that let a published scene present itself to a visitor who touches nothing — where they arrive, and a guided turn around a ring of objects.',
        body: [
            'A published scene has to work for someone who walks up, puts a headset on, and touches nothing — an exhibition visitor rather than an author. Three worldState settings cover that, and they apply to the walk/fly view, which is also the view a VR or AR session runs in.',
            { list: [
                'spawn — where the visitor arrives and which way they face (x, z, yaw, pitch, altY). Put whatever should be read first at that facing; the auto-framed camera of the orbit view ignores it, but walk, VR and AR all honour it.',
                'ringTour — a guided turn for work arranged in a circle. The view holds still on one object for dwell seconds, eases turn seconds round to the next, and repeats: stops (how many objects in the ring), startAngle (which one is first), direction, delay (dead time at the start, so an intro title is read before anything moves) and loop.',
                'The tour turns the visitor and never moves them, so it works the same on a laptop and in a headset. It surrenders permanently the moment the visitor turns the view themselves — an automatic turn that fights the mouse or the thumbstick is worse than none.'
            ] },
            'A caution for headsets: in VR the tour rotates the world around a body that is sitting still, which is the classic recipe for motion sickness — the visitor sees movement they do not feel. Keep turn slow and dwell long, and test on one person before an audience. If comfort matters more than a fixed running order, leave ringTour off and let the visitor turn their own head.',
            'Idle motion is separate and older: an object with no authored animation and no timeline gets a gentle drift (models float and turn, flat media sways) so imported legacy scenes keep the look they had. Objects that were placed deliberately should say animation.mode: static, and anything parented to a group is left alone automatically — otherwise the parts of one object drift away from each other.',
            'Authored motion used to start only when a visitor pressed Walk / Fly, so a scene you had animated opened as a still photograph and came alive one click later. An animation you set now runs from the frame the page opens on, and proximity — an object that comes up as you approach it — works there too. The drift described above is the exception: it stays a walk/fly thing, because it is a guess made on your behalf for scenes that never asked for movement, and the opening frame is not the place to guess. Set animation.mode yourself and the opening frame will show it. The editor holds perfectly still either way, so you can still place things. Fog behaves the same in both views now, and so do the grid’s colours and spacing and the render settings (exposure, tone mapping, antialiasing): what you author is what a visitor sees, before and after the click.',
            'Whether the button is there at all: a published page offers Walk / Fly whenever the room holds objects for it to show — and it does not matter whether the project also has a graph, so a project built in both editors is walkable on the strength of its objects. A project made of nodes and nothing else still has no button, because walk/fly renders objects and would drop the visitor into an empty version of the room they are already looking at. Give that project one real object and the door opens — and VR and AR open with it, since a headset session is entered from inside walk/fly.',
            'A composed opening shot does not close that door either: a project whose entry view is Fixed camera opens on the shot you framed and still offers Walk / Fly, because the shot is where the visit starts rather than a promise the visitor may never move. The mouse and touch stay live on that shot too — the visitor can orbit away from your framing the moment they arrive. Only the camera\u2019s explicit “locked” switch freezes the shot into a still, and only a Code entry view has no button, since it has no room to give one to.',
            'You frame that shot on whatever screen you are sitting at, and that screen is almost always a wide one. A phone held upright sees about half as much from side to side, so a shot framed to the edges of a laptop arrived on a phone with its edges cut off — in a room whose doors are spread across the width, the outer doors were simply not there. A composed shot now steps back on a narrow screen until it holds what you framed, so a visitor on a phone gets the whole shot instead of the middle of it. Nothing changes on a screen as wide as it is tall or wider: there you get exactly the frame you set. Locked shots step back too — that visitor is the one who cannot move to find what was cut.'
        ],
        tags: ['scene', 'room', 'spawn', 'vr', 'exhibition', 'tour', 'walk', 'animation'],
        updated: '2026-09-03'
    },
    {
        id: 'spatial-video-sound',
        category: 'Editing',
        title: 'Video sound you can walk toward',
        summary: 'A video can place its sound in the room, so it swells as a visitor approaches and falls away behind them.',
        body: [
            'Add a video to a space and it brings its sound with it, placed at the video’s position: walking toward it makes it louder, walking away lets it recede. Several videos in one room stop competing, because the one you are facing is the one you hear.',
            'Videos added before this existed stay exactly as they were — silent and flat — because turning sound on retroactively would have changed how every space already built sounds. Switch it on per video when you want it.',
            { list: [
                'spatial — on for videos added from now on, off for older ones. Turning it off returns a video to playing flat at a constant volume.',
                'muted — a muted video has no sound to place, so this has to be off for spatial to do anything.',
                'distance — the reference distance. Inside it the sound is at full volume; past it the sound starts falling away. Smaller values make a work more intimate, and keep neighbouring works from bleeding into each other.',
                'maxDistance — where the falloff stops getting quieter.'
            ] },
            'Sound comes from the video’s own track rather than a separate file, so picture and sound cannot drift apart no matter how long the clip runs.',
            'Two things to expect. A browser will not let any sound start until the visitor clicks, taps or presses a key — until then the scene is silent, which is a browser rule and not something a space can opt out of. And past maxDistance the sound gets no quieter rather than stopping altogether, so in a space with many videos a distant murmur can build up; keep distance small when several works share a room.'
        ],
        tags: ['video', 'sound', 'audio', 'spatial', 'vr', 'exhibition'],
        updated: '2026-08-07'
    },
    {
        id: 'portal-labels',
        category: 'Editing',
        title: 'Naming an embedded work',
        summary: 'A portal that embeds another project floats its name above it — and how that name is set.',
        body: [
            'A portal in embed mode pulls another project into this scene and floats its label above it. By default the label is white type on a dark plate, which stays readable over whatever happens to be behind it — the safe choice when you do not know what the backdrop will be.',
            'When you do know the backdrop, the plate is often the thing spoiling the look. Three settings on the portal control that:',
            { list: [
                'labelColor — the type colour. Defaults to white.',
                'labelPlate — the dark plate behind the type. Set it off to let the name sit directly on the scene. The type outline goes with it, since an outline only exists to separate the letters from a plate.',
                'labelFont — “default” (di.iiii’s own vendored face, the same one every 3D label uses) or “helvetica”. Helvetica here is Arimo, which is metrically identical to Helvetica and Arial and openly licensed, so it can ship with di.iiii. Real Helvetica and Arial cannot: they are proprietary, and 3D labels cannot reach the fonts installed on a visitor’s machine the way a web page can.'
            ] },
            'Fonts are chosen by name from a fixed list rather than by URL on purpose — the renderer will fetch whatever address it is handed, and a project document should not be able to point it at an arbitrary site.',
            'Left alone, every one of these keeps the original look, so existing portals are unaffected.'
        ],
        tags: ['portal', 'label', 'typography', 'embed', 'exhibition'],
        updated: '2026-08-07'
    },
    {
        id: 'walking-through-a-portal',
        category: 'Editing',
        title: 'Walking through a door',
        summary: 'In walk mode a portal opens by walking into it — and its name appears as you near it.',
        body: [
            'A portal in gateway mode draws a ring on the floor and leads somewhere else. Clicking that ring has always been the way through, and still is — from a desk, in view mode, a click is the quickest way in.',
            'In walk mode it was the wrong verb. The hands are on the movement keys or the joystick and the mouse is looking around, so entering a door meant stopping, aiming a cursor at a ring and clicking it. In a headset there is no cursor to aim at all. So walking into the ring now takes you through it, the way a door works.',
            'What that means for a space you are building:',
            { list: [
                'It fires when the visitor reaches the ring itself, not from across the room — about the width of the ring you can see. A portal scaled larger is a larger door and opens from proportionally further out.',
                'It fires once per arrival. Standing in the ring does not repeat, and stepping half out and back in is still one arrival; the visitor has to leave the doorway properly before it is a doorway again.',
                'A portal with no space named leads nowhere, exactly as its click does.',
                'Embed portals — the kind that pull another project into this scene — are windows, not doors. Walking up to one does nothing, so an exhibition floor built out of them stays walkable.',
                'A visitor who arrives standing on a portal does not get sent straight back out of it. Nothing travels until they have been seen clear of every ring in the room, so two rooms whose doors face each other cannot bounce someone between them.',
                'Going through a door on foot keeps you on foot: the room on the other side opens already in walk mode, provided it is walkable at all. A click in view mode still arrives in view mode.'
            ] },
            'A door also announces itself on the way in. Its name floats hidden until the visitor is within a few strides, then scales up as they approach — so a hall of many doors reads as architecture and colour from the entrance, not as a wall of overlapping nameplates. In view mode, pointing at a ring shows its name the same way; in the editor every name stays visible, since the author needs to see what points where.',
            'Nothing changes in an embedded page or in a preview thumbnail: those have no walker, so there is nothing to walk into.'
        ],
        tags: ['portal', 'walk', 'navigation', 'vr', 'exhibition', 'visiting'],
        updated: '2026-08-24'
    },
    {
        id: 'portal-door-shape',
        category: 'Editing',
        title: 'What shape a door is',
        summary: 'A gateway portal can be a square-cornered frame you walk through instead of a glowing ring on the floor.',
        body: [
            'A gateway portal has always drawn one thing: a glowing ring lying flat on the floor, with a soft halo around it. That reads well in a dark, atmospheric room, and it is still what every door does unless you say otherwise.',
            'It is also the only thing a door could be, which made some rooms impossible to build. A ring is a circle with a glow — and a space built to the studio’s own identity has square corners everywhere, hairline edges, flat fills, and no glow at all. There was no way to author a doorway that belonged in one of those rooms.',
            'So a portal now has a shape:',
            { list: [
                'style: "gateway" — the ring and its halo. The default, and exactly what it has always looked like.',
                'style: "frame" — a threshold standing on the floor: two uprights, a lintel across the top, a sill across the bottom, all square-cornered and flat, with no halo. The opening carries a barely-there fill that is also its tap target, so pointing at the doorway itself works the way pointing at the ring does.'
            ] },
            'Both shapes are the same door in every other respect. They take the portal’s colour, they carry the same nameplate that appears as a visitor approaches, they open on a click in view mode, and they are entered on foot in walk mode from the same distance — a frame is drawn exactly as wide as the ring it replaces, so nothing about walking through changes. Scaling the portal scales the door.',
            'A frame stands up out of the floor rather than lying in it, so it wants to sit at floor level; a portal placed high in the air will have its doorway hanging there. Rotating the portal aims the doorway, the same way it aims any other object.',
            'Left alone, a portal keeps the ring — no existing room changes.'
        ],
        tags: ['portal', 'door', 'brand', 'exhibition', 'walk'],
        updated: '2026-09-03'
    },
    {
        id: 'text-reveal',
        category: 'Editing',
        title: 'Text that types itself',
        summary: 'A text object can reveal itself one character at a time instead of appearing all at once.',
        body: [
            'A text object normally draws in full the moment the scene loads. Setting a reveal on it types the text out instead, line by line, which suits work made of questions or statements the visitor is meant to read in order rather than take in at a glance.',
            { list: [
                'mode — “none” (the default, and what every existing text does) or “typewriter”.',
                'speed — characters per second. Around 30 reads as deliberate; 60–80 feels like normal typing. A long text at a slow speed can run for half a minute, so count the characters before choosing.',
                'delay — dead seconds before the first character, so a visitor has time to arrive and look at the right thing.',
                'lineDelay — an extra pause at the end of each line. Blank lines cost only this pause, so they act as beats between stanzas.',
                'loop and hold — off by default. When loop is on, the finished text holds for hold seconds and then types again from the top.'
            ] },
            'The reveal starts when the text comes into the scene, not when the visitor looks at it, and it is purely visual — the text is always fully present in the document, so copy, search and translation are unaffected.',
            'Only the line currently being typed is redrawn; finished lines are drawn once and left alone. That keeps a long text cheap enough for a headset, where redrawing a whole block of type every frame would not be.'
        ],
        tags: ['text', 'typography', 'animation', 'entities', 'exhibition'],
        updated: '2026-08-07'
    },
    {
        id: 'admin-manage',
        category: 'Spaces & access',
        title: 'The admin console',
        summary: 'The admin console, at /admin, is admins-only; your own spaces are managed from /studio.',
        body: [
            'The admin console is di.iiii’s console for admins. It lives at /admin and is visible to admin accounts only — everyone else is pointed back to their Spaces page. Owners never need it: your own spaces are fully self-service on /studio.',
            'Admins manage everything from the admin console → Spaces and users: a directory tree of spaces, each expanding to its projects. Its list has two groups. Spaces and people: Spaces and users, Open call, Agent sessions, Visitors (the programs that called the API, with a block switch). Operator tools (staff): Overview, This scene, Log and settings, Machines. On/off settings are switches that say On or Off and what they touch; flip one back to undo. Refresh loads the lists again without reloading the page, and Back to the space leaves the console; the header shows counts for the work at hand instead of 3D telemetry while you administer.',
            { list: [
                'Create / rename / delete spaces and projects inline.',
                'Edit a space or project’s public link (slug) separately from its rename — the id underneath never changes, so old links stay valid.',
                'Toggle Public / Permanent / Locked, set the published project, and choose the default space.',
                'Set the guest entry (shared global space) and grant per-account access and roles (viewer / editor / admin).'
            ] }
        ],
        tags: ['admin', 'manage', 'access', 'slug', 'ops graph'],
        updated: '2026-10-29'
    },
    {
        id: 'admin-estate',
        category: 'Spaces & access',
        title: 'Machines — the computers behind di.iiii',
        summary: 'A read-only map of every machine, address and store the studio runs, shown in the admin console under Machines.',
        body: [
            'Admin console → Machines shows the studio\u2019s infrastructure map: the tailnet topology, every machine and what it is for, what runs where, the public names, and the totals \u2014 threads, memory, storage, GPUs, backups.',
            'It is written and kept in a private repository, not in this one. This repository is public, so the map is never committed here and never served from the static site; the server reads it from a path given at deploy time and hands it only to admin accounts.',
            { list: [
                'A host that was never given the file says so plainly \u2014 that is the normal state, not a fault.',
                'The map is displayed in a fully sandboxed frame: no scripts, no forms, no same-origin access.',
                'Source name, last-modified date and size are shown above it, so a stale copy is visible rather than believed.'
            ] }
        ],
        tags: ['admin', 'estate', 'infrastructure', 'diagnostics'],
        updated: '2026-10-29'
    },
    {
        id: 'admin-tool-ring',
        category: 'Spaces & access',
        title: 'Tool ring — the tools at your pointer',
        summary: 'Choose which tools are on the ring at your pointer, their order and names, and the button that opens it.',
        body: [
            'Admin console → Tool ring sets the ring that opens at your pointer on a computer where the tool ring is installed. The picture is drawn by the ring itself from what is on the page, so what you see is what opens.',
            { list: [
                'Turn a tool on or off, rename it, move it up or down. Up to eight tools can be on.',
                'Add your own: a web page, an installed program or a desktop number.',
                'Pick what opens it: a thumb button of the mouse, the middle button held, three fingers swiped on a touchpad, one key held (` or Caps Lock), or Shift and Super held together. Each has its own row.',
                'Over a chat, the clock or a di window the ring can show tools for that place. Always this ring keeps it the same everywhere.',
                'Nothing changes on the ring until you press Save. Back to the save before returns the last settings; Starting set brings back the tools it came with.'
            ] },
            'The page works only in di on that same computer. di on another address says so here and shows no settings. The same settings are in the Tool ring window, opened from that computer\'s launcher.'
        ],
        tags: ['admin', 'tool ring', 'pointer', 'shortcuts', 'settings'],
        updated: '2027-01-02'
    },
    {
        id: 'agents-board',
        category: 'Spaces & access',
        title: 'Agent sessions — who is working on this machine',
        summary: 'An operator-only map of the Claude Code sessions and agents working on this machine.',
        body: [
            'Agent sessions, in the admin console, shows the AI sessions working alongside you: a live map of every running Claude Code session, which checkout and branch each one holds, and a directory of recent chats with their topics.',
            'Selecting a session opens its detail: the subagent tree it spawned, its background-job state, and the tail of its conversation.',
            { list: [
                'The map links each live session to the checkout it is editing — two sessions on one tree is visible at a glance.',
                'Live status (busy / shell / idle) updates every few seconds.',
                'This section reads local machine data, so it only exists when serverXR runs on your own machine in dev mode. Deployed environments serve nothing here. On an install that signs people in, the server shows it to admins only.'
            ] }
        ],
        tags: ['admin', 'agents', 'ai', 'sessions', 'operator'],
        updated: '2026-10-29'
    },
    {
        id: 'keyboard-shortcuts',
        category: 'Editing',
        title: 'Keyboard shortcuts',
        summary: 'Move around and control the UI faster.',
        body: [
            { list: [
                'H — toggle the UI',
                'F or . — frame the selection (Studio)',
                'Ctrl+Z — undo · Ctrl+Y or Ctrl+Shift+Z — redo (granular: reverts only your own last change, collaborator-safe)',
                'Shift+D — duplicate and move · Ctrl+D — duplicate in place · Delete/Backspace — remove',
                'G / R / S — move, rotate, scale gizmo; X / Y / Z constrain the axis, Shift+X / Y / Z keep a plane; hold Ctrl to snap (Ctrl+Shift finer) or type an exact value (degrees for R, factor for S)',
                'Alt+G / Alt+R / Alt+S — clear location / rotation / scale',
                'While moving/rotating/scaling: Enter, Space or click — confirm · Esc — cancel and put everything back',
                'A — select all · Alt+A — deselect all',
                'Mouse wheel — zoom (always; it never rotates the view)',
                'WASD — walk when you are inside a scene; click (or drag) to look with the mouse; scroll — step forward/back toward what you face',
                'F — fly mode (Space / Q up, C / E down); on phones, up/down buttons appear while flying',
                'L — head light, in a project that turns it on: a flashlight that follows where you look, off until you press L (in other projects L does nothing)',
                'VR & AR controllers — left stick walks, right stick turns and flies (push the stick up/down); works in passthrough AR too; a hint appears in-headset the first time you enter'
            ] }
        ],
        tags: ['shortcuts', 'controls', 'vr'],
        updated: '2026-10-28'
    },
    {
        id: 'api-and-agents',
        category: 'For developers',
        title: 'API & agents',
        summary: 'Read and drive spaces and projects over the serverXR REST API, or hand di.iiii to an agent over MCP.',
        body: [
            'di.iiii exposes a structured REST API under /serverXR/api/ for developers and AI agents. The path itself is not a page: the machine-readable list of what the API can do is an OpenAPI 3.1 document at /serverXR/api/catalogue. It shows what the asking program may call, so a program that is not signed in sees fewer endpoints than a signed-in one.',
            { list: [
                'GET /serverXR/api/health — backend health',
                'GET /serverXR/api/auth/session — session + space quota state',
                'GET /serverXR/api/spaces — spaces visible to you',
                'GET /serverXR/api/spaces/:id/projects — projects in a space',
                'GET /serverXR/api/spaces/:id/scene — a space’s scene as JSON',
                'GET /serverXR/api/projects/:id/document — a project as JSON'
            ] },
            'Reading a public space needs no sign-in. Changing anything does: a browser session, or the token a terminal login (di login) gives — and a terminal login is refused anything public (publish, delete, invites). On a local install with sign-in off, nothing needs one. Name your program in the User-Agent; the rate limits are in “Apps, scripts and AIs”.',
            'To hand di.iiii to an agent, run di mcp from an install (node sdk/mcp.mjs from a checkout). It is an MCP server with four tools whatever the server can do — di_find, di_describe, di_call and di_run — and it reads the catalogue of the server it talks to. The server stays the protection: it refuses what the token may not do, and public moves are refused unless the person who launched the server allows them and each call carries a confirmation. A fifth tool, di_context, returns what di.iiii is and the words it uses, at the level your key reaches.',
            'The same door can run over HTTP for an assistant that adds tools by address: node sdk/mcp.mjs --http 8787 --base <the server’s /serverXR address>. Each request must carry its own di.bo act token as Authorization: Bearer; without one the door answers 401 and does nothing. Over HTTP it never makes anything public, and it leaves out the rig tools.',
            'Realtime updates are delivered over WebSocket (socket.io) and SSE.'
        ],
        tags: ['api', 'developers', 'agents', 'mcp', 'catalogue', 'openapi', 'context', 'remote', 'http'],
        updated: '2026-10-27'
    },
    {
        id: 'dev-copy-label',
        category: 'For developers',
        title: 'Which copy is this tab?',
        summary: 'A tab running a developer copy of di.iiii wears a small label at the bottom right: "dev copy · <tree>".',
        body: [
            'A developer copy is di.iiii run from a git checkout (a "tree") by the di-dev tool, so a change can be tried without touching your real di. It looks the same as your real di, so it says so: a small label at the bottom right of every surface reads "dev copy · <tree> · your di\'s data", with the checkout\'s name.',
            { list: [
                'your di\'s data — the copy shows your real di\'s spaces and projects, and what you change there is saved there.',
                'SCRATCH data, thrown away (red) — the copy has its own throwaway data; nothing done in it is kept.'
            ] },
            'Your installed di and the live sites never show this label. Hover it for the one-sentence explanation.'
        ],
        tags: ['dev copy', 'tree', 'checkout', 'di-dev', 'developers'],
        updated: '2026-10-02'
    },
    {
        id: 'license-and-openness',
        category: 'For developers',
        title: 'License & openness',
        summary: 'di.iiii is open source under AGPL-3.0 — read it, run it, self-host it; your content stays yours.',
        body: [
            'di.iiii’s code is licensed under the GNU AGPL-3.0 (see the LICENSE file in the repository). Anyone may read, use, modify, and self-host it; anyone who hosts a modified copy must publish their changes under the same license — the commons can grow but not be enclosed.',
            'Content is separate from code: spaces and projects you create belong to you, and published spaces stay free to visit — no login is ever needed to view a public space.',
            'Self-hosting is a supported path (npm run selfhost, docs/deploy/SELF_HOST.md), and space bundles are exportable, so your work is never locked to this host.'
        ],
        tags: ['license', 'open source', 'agpl', 'developers'],
        updated: '2026-07-19'
    },
    {
        id: 'privacy-and-terms',
        category: 'Spaces & access',
        title: 'Privacy & terms',
        summary: 'What di.iiii stores about you and under which terms — plainly, at /privacy and /terms.',
        body: [
            'Two pages disclose how di.iiii treats you: /privacy describes exactly what is collected (the session cookie, what each of the four sign-ins keeps — GitHub, Google, Telegram and password — uploads, logs and where an IP address is kept, retention and backups, and the services that see your requests) and what is deliberately not (no third-party analytics, no tracking that links visits together) — including the parts that are not built yet, named as gaps rather than hidden.',
            '/terms covers the AGPL-3.0 license, the 3-free-spaces limit, and the append-only nature of anonymous inscriptions.',
            'Visits are counted anonymously first-party: one event per page load with path, time, and referring site — no cookie, no IP, nothing identifying.',
            'Programs that call the API (apps, crawlers, scripts) are counted per day by the name they give and, for apps that publish one, the contact in their User-Agent — never an address or a page. See the Apps, scripts and AIs article.',
            'For anything the pages do not answer, or to request account or data removal by hand: info@thedi.studio.'
        ],
        tags: ['privacy', 'terms', 'legal', 'data', 'contact'],
        updated: '2026-10-26'
    },
    {
        id: 'for-apps',
        category: 'For developers',
        title: 'Apps, scripts and AIs',
        summary: 'Programs are welcome to read public di.iiii. Name yourself in the User-Agent and you get more room — /for-apps has the rules.',
        body: [
            'Anything a visitor without an account can open — public spaces, published pages, /spaces, this wiki, and the API reads behind them — is open to programs too: apps, scripts, search engines and AI crawlers, for answering and for training alike. robots.txt welcomes them all, and /llms.txt describes di.iiii for language models: what it is, in markdown at /ai/about.md, and what each word means, at /ai/words.md.',
            'Say who you are with a User-Agent carrying your program’s name, version and a contact in parentheses, the way MusicBrainz asks: “SpaceMirror/1.4 ( ops@example.org )” or “my-bot/0.2 (+https://example.org/bot)”.',
            { list: [
                'Identified apps and crawlers: 300 API reads a minute from one address.',
                'Anonymous programs (curl, python-requests, no User-Agent at all…): 30 a minute, and the 429 says how to identify.',
                'People in a browser, and anyone signed in with an account or a token, are not counted against either.',
                'Off-limits: /admin, /preferences, private spaces, anything behind sign-in, and sending forms automatically.'
            ] },
            'A name is only what a program claims, so the per-address limits hold whatever the header says. di.iiii keeps a count per day per program name and the contact it published — no addresses, no pages read — for 90 days. Admins see that guest book in the admin console → Visitors, and can turn a program away by name; it then gets a 403 pointing back to /for-apps. Nothing is counted on a local install.',
            'For a higher allowance or a block you think is a mistake: info@thedi.studio. A security problem goes to the same address; /.well-known/security.txt says so in the form security tools read.'
        ],
        tags: ['api', 'apps', 'ai', 'crawlers', 'bots', 'user-agent', 'rate limit', 'llms.txt', 'llms-full.txt', 'robots.txt', 'security.txt', 'developers', 'markdown', 'assistant'],
        updated: '2026-10-27'
    },
    {
        id: 'github-sync',
        category: 'For developers',
        title: 'GitHub sync',
        summary: 'Connect a space to a GitHub repo — pushes auto-update the live space.',
        body: [
            'A space can be linked to a GitHub repo so every push updates the live space automatically, through the di.iiii GitHub App. No command line needed — space owners connect from the Spaces page (/studio → GitHub sync on your space card); admins have the same panel in the admin console → Spaces and users.',
            { list: [
                'Open GitHub sync on your space card, click the connect button — GitHub asks which repos to allow (one time).',
                'Back in di.iiii the repo list fills in by itself — pick your repository from the dropdown and it connects immediately.',
                'Edit your repo’s entry file (e.g. index.html) and push — the space re-syncs in seconds.',
                'Advanced: add a di-space.json manifest to the repo and pushes sync the whole space: "include" globs bring extra code files (css/js/…), "assets" globs upload the media your entry references (videos, images, models) with their URLs rewritten automatically. Without a manifest, only the entry file syncs.',
                'Sync is one-way (repo → space); Disconnect anytime.'
            ] }
        ],
        tags: ['github', 'sync', 'developers', 'deploy'],
        updated: '2026-08-19'
    },
    {
        id: 'unsaved-changes',
        category: 'Editing',
        title: 'When the server does not answer',
        summary: 'Your changes wait in this browser, the page says how many, and they are sent when the server is back.',
        body: [
            'Every change you make to a project in Studio or Nodes is sent to the server that holds it. If that server does not answer — a local install that was stopped, a laptop that lost its network — a bar across the top of the page says so: “Not saved — server unreachable · 3 changes waiting”. Keep working if you like; the count follows.',
            { list: [
                'The waiting changes are kept in this browser, so a reload or a closed tab does not lose them. When the project is opened again and the server answers, they are sent, and the bar goes away.',
                'Changes the server already has are not sent twice.',
                'While changes are waiting, leaving the page asks first.',
                'They are kept at this address only. The same project opened at another address (127.0.0.1 instead of local.thedi.studio, say) is another browser store and does not see them — come back to the address you worked at.',
                'If the server at this address turns out to hold another copy of the project (an older or different database), the changes are not sent to it. They stay in this browser and the project’s activity list says so.'
            ] }
        ],
        tags: ['save', 'saving', 'not saved', 'offline', 'server', 'reload', 'sync', 'local'],
        updated: '2026-10-07'
    },
    {
        id: 'google-drive-import',
        category: 'Editing',
        title: 'Import from Google Drive',
        summary: 'Connect your Drive and pick files with the Google picker, or paste a public share link.',
        body: [
            'In the Studio editor open the Create window — the Google Drive section sits right under Import files, already expanded. Two ways to bring files in:',
            { list: [
                'Connect your Drive: sign in with Google once, then hit Pick from Drive — Google’s own file picker opens, and whatever you pick imports into the current space. di.iiii can only ever see the files you pick, nothing else in your Drive.',
                'Files you picked before stay searchable in the panel for quick re-import.',
                'Public link: paste an “Anyone with the link” file URL — no login needed. A shared folder imports every file inside (needs GOOGLE_API_KEY on the server).',
                'Native Google Docs/Sheets/Slides come in as PDF/CSV; other files keep their original bytes.',
                'Imported files land in the space asset store exactly like uploads, so they work everywhere.',
                'Disconnect anytime — it removes your stored Drive access from the server.'
            ] }
        ],
        tags: ['assets', 'google', 'drive', 'import', 'studio', 'picker'],
        updated: '2026-08-19'
    },
    {
        id: 'asset-commons',
        category: 'Editing',
        title: 'The asset commons',
        summary: 'Share an asset publicly once — anyone can find it and reuse it in their own space.',
        body: [
            'The commons is the shared, public asset library across all of di.iiii. In the Studio editor open the Create window:',
            { list: [
                'Share: next to any file in the Files list, click Share — it becomes a public asset anyone can discover. Click Public to take it back down. Sharing needs a signed-in account; guests can browse and import from the commons but not publish to it.',
                'Reuse: click Commons, search what others have shared, select, and Import — the assets are copied into your space instantly (they are content-addressed, so nothing re-uploads). Then hit + Add on the file to place it in your scene.',
                'Shared assets keep their sharer label, and the bytes stay in the origin space — the commons is an index, not a second copy.',
                'Moderation: admins see the full commons in the admin console → Spaces and users (Asset commons section) and can remove any entry; the origin space keeps its file.'
            ] }
        ],
        tags: ['assets', 'commons', 'share', 'public', 'studio'],
        updated: '2026-08-19'
    },
    {
        id: 'upload-privacy',
        category: 'Editing',
        title: 'What happens to a photo you upload',
        summary: 'Uploaded images have their embedded camera metadata — including GPS location — removed before they are stored.',
        body: [
            'Photos carry hidden EXIF metadata: the GPS coordinates where the shot was taken, the device model, the exact timestamp. Because published spaces are public, anyone who could see the image could read that data too.',
            { list: [
                'Images (JPEG, PNG, WebP, TIFF, AVIF, GIF) are re-encoded on upload and stored without EXIF, IPTC or XMP metadata.',
                'Rotation is preserved: the orientation is applied to the pixels before the tag is discarded, so portrait photos stay upright.',
                'SVG files are left untouched — re-encoding would turn a vector into a bitmap.',
                'An image whose metadata cannot be removed is refused, not saved — you get an error asking for a JPEG or PNG instead. iPhone HEIC photos are the usual case: set Camera → Formats → Most Compatible on the phone, and the photos arrive as JPEG.',
                'Photos imported from Google Drive go through the same scrub, and are refused on the same terms.',
                'Video, audio, 3D models and archives are stored as uploaded; their metadata is not stripped.',
                'This applies to new uploads. Images uploaded before this change keep the metadata they arrived with.'
            ] }
        ],
        tags: ['assets', 'uploads', 'privacy', 'exif', 'photos', 'heic'],
        updated: '2026-08-22'
    },
    {
        id: 'open-call-applications',
        category: 'Spaces & access',
        title: 'Open-call applications',
        summary: 'A space’s published page can carry an application form; submissions are stored in di.iiii and reviewed in the admin console → Open call.',
        body: [
            'A space’s published page (like the Beyond Form open call) can host its own application form. Submissions are stored in di.iiii and — where the call uses one — mirrored to the organizers\u2019 Google Form in the background.',
            { list: [
                'Review: admins open the admin console \u2192 Open call to see applications with status chips (new / shortlist / accepted / declined), per-applicant notes, and status counts.',
                'Filter by status, expand a row for the full answers, and export everything as CSV for sharing with partners.',
                'Delete removes an application permanently (confirmation required) — use it to clear test submissions and junk entries.',
                'The public submit endpoint is unauthenticated and rate-limited; reviewing, updating, and deleting require an admin session.'
            ] }
        ],
        tags: ['open call', 'applications', 'admin', 'forms'],
        updated: '2026-08-19'
    },
    {
        id: 'orders',
        category: 'Spaces & access',
        title: 'Orders from visitors',
        summary: 'A page of your space can take orders, without accounts and without names. Every order has a code, the buyer writes to you with it, and you see all orders in one list.',
        body: [
            'A code page you made in di.iiii (a small shop, for example) can send an order to its own space: a code and what was ordered, nothing about the person. The buyer then writes to you with the same code. The list is at /<space>/studio/orders. The owner also finds it on the Spaces page: Manage → Orders from visitors.',
            { list: [
                'Who can read it: the people who can edit this space, and the admins of this di. Not visitors, not guests, not people who edit other spaces. An order is never part of the page, of a project, of a space saved to a file, or of a copy or a sync of the space.',
                'Switch it on: orders are off in every space at first. The owner or an admin turns on “Visitors can send orders” above the list, and the space has to be public. When it is off, or the space is private, no new order comes in; the ones already there stay.',
                'Work through it: a new order waits for the message. When the buyer has written, press “Message is there”, later “Done” or “Cancelled”. Everybody who opens the page can send an order, so one without a message counts for nothing.',
                'Delete: the owner or an admin deletes an order for good. A space that goes to the Trash takes its orders along, and Restore brings them back. Before a space is deleted, di says how many orders go with it.'
            ] },
            'WHAT A PAGE SENDS. POST /serverXR/api/spaces/<space>/orders with JSON: code (3 to 20 capital letters, digits or -, a new one for every order), items (1 to 30), total and currency. An item has a name and a count, and if you like a price for one piece, colors (#rrggbb) and small still pictures (as data: png, jpeg or webp). Any other field is refused, so a name or a phone number cannot get in by mistake. An order has at most 60 000 characters, one address can send 120 in 10 minutes, and a space keeps 2000.',
            'WHAT COMES BACK. A yes is { ok: true, number: 12 }. A no is { ok: false, code, error }, and error is a sentence for the visitor. Write “sent” only after a yes. When no answer comes at all, let them send the same order again: with the same code it is kept only once.',
            'AN EXAMPLE for a code page, with your space’s name in place of my-space.',
            `<style>body { background: white; color: black }</style>
<button id="order">Order a fox</button>
<p id="answer" role="status"></p>
<script>
  const code = 'FOX-' + crypto.getRandomValues(new Uint32Array(1))[0]
  const order = {
    code,
    items: [{ name: 'Fox', count: 1, price: 3000, colors: ['#cc3333'] }],
    total: 3000,
    currency: 'AMD'
  }
  const say = (text) => { document.getElementById('answer').textContent = text }

  document.getElementById('order').onclick = async () => {
    say('Sending…')
    try {
      const response = await fetch('/serverXR/api/spaces/my-space/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(order)
      })
      const answer = await response.json()
      say(answer.ok ? 'Sent. Now write to us with the code ' + code + '.' : 'Not sent. ' + answer.error)
    } catch {
      say('Not sent. Please check your connection and press the button again.')
    }
  }
</script>`
        ],
        tags: ['orders', 'order', 'shop', 'code', 'visitors', 'code page'],
        updated: '2026-12-25'
    },
    {
        id: 'open-inscriptions',
        category: 'Spaces & access',
        title: 'Open inscriptions',
        summary: 'A public space can opt in to anonymous, append-only inscriptions — visitors add one line of text, and optionally one drawing, to the scene.',
        body: [
            'Open inscriptions let an artwork or event page write a visitor’s answer into a di.iiii space without accounts or tokens (built for br_id_ge’s vi.ritual: complete the rite, and your inscription becomes a persistent object in the space).',
            { list: [
                'Opt-in per space: PATCH /api/spaces/:id with { "openInscriptions": true } (owner or admin). The space must also be public.',
                'Visitors POST /api/spaces/:id/inscriptions with { name, word } — the server itself builds a single sanitized text object (insc-…) and appends it to the scene. Arbitrary ops are impossible on this path; the generic ops route stays fully gated.',
                'Creating an inscription returns a one-time proof. Only its sha256 is stored, so the visitor — and nobody else — can DELETE /api/spaces/:id/inscriptions/:inscId to unmake exactly their own crossing. Inscriptions made before proofs existed cannot be unmade this way.',
                'An inscription may also carry a mark: the drawing the visitor made, as an opaque m1.… token (base64url, capped). The server validates its shape and never parses it, so a viewer can render the line that was actually drawn instead of a shape derived from the id. A malformed or oversized mark is dropped and the inscription still succeeds — a drawing can never cost someone the crossing.',
                'PUT /api/spaces/:id/inscriptions/:inscId/mark with { proof, mark } replaces the mark afterwards (the same authority that unmakes a crossing, writing that one property and nothing else) — for pages where the drawing is made after the inscription was already sent.',
                'Rate-limited per client, capped at 999 inscriptions per space; setting allowEdits=false pauses new inscriptions instantly, and restore-snapshot remains the recovery path.'
            ] }
        ],
        tags: ['inscriptions', 'spaces', 'public', 'br_id_ge'],
        updated: '2026-08-19'
    },
    {
        id: 'raw-lane',
        category: 'Editing',
        title: 'The node editor: free-form nesting',
        summary: 'di.iiii’s node editor lives at /<space>/raw. Any node can hold a graph of its own, and entering a Scene opens it fullscreen.',
        body: [
            'The node editor is the other way to build: a canvas, nodes on it, and wires between them. Its core idea is free-form nesting — no node type is a singleton, and any node can be entered to author a graph inside it.',
            { list: [
                'A space’s projects are listed at /<space>/raw/projects — the same list as /<space>/studio, with the same drafts, shelves and trash, but a card opens its project here on the node canvas and + New project starts on an empty one (same sign-in rules as Studio). ← Projects at the top of a project comes back to this list. /<space>/raw opens the canvas itself — a scratch surface stored in your browser, not on the server; /open/raw is that canvas addressed to the communal open space.',
                'A canvas can become a real project: the ⋯ menu’s “Save to <space>” copies what is on it into the space you are in, names it, and opens it as a project — from then on it syncs, opens on another device, and can be shared. The canvas itself is left as it was, so the scratch surface stays yours.',
                'One project, two editors: the ⋯ menu’s “Open in Studio” swaps the project you are in over to the Studio editor, and Studio’s toolbar “⇄ Nodes” button swaps it back. A project made here shows as “Nodes” in Studio’s project list.',
                'Everything standing in the room is on the canvas: each thing made in Studio (a box, a sphere, a lamp, a model, a group) is a card below the nodes, and a row in the outliner — a grouped thing sits under its group, one step in, as in Studio’s Objects list. Click a card and the thing is selected, with its inspector; its card carries no sockets, because a thing is not wired. The card places are worked out from the project each time you open it and are never saved into it. The toolbar count names both — “4 nodes · 3 things” — and a phone shows one number, how many rows the outliner will list. A project built only in Studio opens here on its cards, with its toolbar.',
                'In the room (the Scene button, or a Scene window) a thing can be dragged across the floor, and Shift lifts it — the same as a node. Only letting go writes the move: one edit, one undo step, and Studio open in another tab sees it land. Pressing any part of a group moves the whole group; a thing locked in Studio stays where it is.',
                'Enter any node with its “Enter ›” button; the breadcrumb tracks your depth and Escape steps back out one level at a time.',
                'Entering a Scene node opens its 3D viewport fullscreen; the ← Scene button in the toolbar drops back to the graph.',
                'The canvas stays clear on purpose — what you place stands in the room, not behind the cards. So the toolbar’s Scene button counts it: “Scene · 3” means three things are standing in the room at the level you are on, and it changes the moment you place the first one. Plain “Scene” means the room is still empty. On a phone the toolbar drops the words and keeps the controls — the arrow, the count, the ⋯ menu.',
                'The palette groups its nodes into seven families by what you are doing — bring in, make, numbers, the scene, watch, send out, agents — each with its own colour, the same colour the node’s card wears on the canvas. Typing dissolves the groups into a flat search. It only lists node types that actually compute or render; a “shell” tag marks anything that places but carries nothing yet, and “local dev” marks nodes that only work against a local dev server.',
                'While you drag a wire, every input that can take it lights up and every input that cannot goes quiet — an incompatible drop no longer fails silently.',
                'Starting from nothing: a blank canvas shows a “Build an example” button in the canvas’s lower band (out of the double-click zone). It builds a scene with a light, a cube, a colour wired into that cube, and an empty Model node waiting for your own file — plus a note giving the moves in plain words. It only offers itself on a truly blank canvas at the top level: inside a container the empty state stays yours (a stray double-click used to inject the whole demo INTO the container being filled); the ⋯ menu still offers it deliberately, anywhere. It is there because a blank canvas opens with no toolbar at all, so the ⋯ menu (which also offers it) does not exist for the person most likely to want it.',
                'The Geo is the plain container — TouchDesigner’s Geometry COMP, by name. It arrives empty but is visibly a place (a faint floor tile marks its footprint), you enter it and collect what you need — objects, models, Lights — and everything renders inside it and travels with it. It adds nothing of its own — no shell, no rules — and it gives out what it collects: a Geometry port carrying everything standing in it as one shape, so Geo → Merge → Constructor composes collected scenes, and a Geo standing inside a Geo carries through. When in doubt, build in a Geo. A Geo stands on the floor, and in the scene a click picks up the whole Geo — drag it or set its Position to part two geos; enter the Geo to handle one thing inside. A place shows only what stands IN it: objects made in Studio’s Create window live in the project’s top scene and never appear inside a container — except when Studio is standing inside a Geo (Studio inside a Geo), where Create makes nodes inside it.',
                'Light and Environment are two nodes now, because they were always two things. A Light is a lamp: a real point light with a glowing marker, standing wherever you put it — top level or inside any container, no disappearing act. An Environment is the scene’s settings: the ambient wash and one sun (colour, intensity, direction), one per level, the ● toggle picking the active one. Old projects made before the split keep their old Light nodes and light exactly as they did.',
                'The Camera is the authored eye. Placing one never steals the view: it stands in the scene as a small housing until the ● toggle on its card marks it as the eye for this level. Marked, the scene is seen through it — Position, Look At and FOV are inputs like any other, so a wire can move the shot — its housing disappears, and orbiting is off because the shot is authored. Unmark (or delete) it to look around freely again.',
                'The projector cable: /out. Every project has an output address — /{space}/raw/projects/{id}/out — that renders just the scene, read-only, no toolbar, following every edit live. A space\'s own canvas has /{space}/raw/out (same browser only — a local canvas lives in that browser). Add ?scope= to output a container\'s scene; mark a Camera ● there and the output holds the authored shot. If the space is public, /out is public with it — open it on the show machine, press F11, walk away, no sign-in anywhere. In a private space it stays behind the same gate as the editor, so that machine has to be signed in as someone with access. The space\'s own canvas /out is always gated: it renders whatever is in THAT browser, so there is nothing in it to show anyone else.',
                'The Constructor is the first node made of nodes: a container that wears whatever shape the nodes inside it build. Place parts inside and it wears them — wire an Out door only when you want to say “exactly this, nothing else”. See “The Constructor: a node made of nodes”.',
                                'In the scene, touch works the way you expect: click an object to select it, click empty floor to deselect, drag to move it (the camera holds still), hold Shift while dragging to lift it, Ctrl/Cmd+D to duplicate the selected node.',
                'The canvas is clear — always. Cards on flat paper, nothing behind them. The scene is a view you open: the Scene window (drag its corner glyph to size it), the Scene button or the palette\'s Scene command for fullscreen, and /out for a whole display. Fullscreen survives walking through doors: each door swaps which scene fills the screen.',
                'One rule for every place: a container shows only what stands IN it. A Geo draws its contents in the scene; a Scene is its own stage, seen through its window or by entering it; a Constructor shows only what reaches its doors. The 3D Desk is no longer offered — Geo is the place that does that job (old desks keep working exactly as they were).',
                'A container has a wall, and you make holes in it. Enter a Scene, a Geo or a Studio, place an In node inside it, and a port with that name appears on the container’s outer face — wire something into it from outside and the In node hands that value to whatever it feeds inside. An Out node does the same in reverse. This is how TouchDesigner, Blender, Max and Unreal all do it, and it is the answer to “I can’t connect anything to a Scene”. Renaming a doorway never breaks its wire: the port is identified by the node itself, not by its name. Two limits worth knowing — a doorway only makes a port on the container it is INSIDE, and a Code node (node.null) cannot grow one, because its ports are already fully hand-declared.',
                'Standing inside any node, “what is it made of” — beside the “inside X” label, and on the canvas itself when there is nothing in there — opens a reading of that node: what it takes and gives with the values going through it at that moment, where each of those values came from, what works them out, what puts the node on screen, and what is inside it. Every node answers the same four, so reading one teaches you how to read all of them. It is the honest answer to “why can’t I see what a cube is”: a cube has no inside because it is made of code rather than of other nodes, and this says what it has instead.',
                'A container also gives out its own settings, and only those: a Scene offers its Title and Sky, a Geo its Position, Rotation and Scale, a Studio its Title. Nothing about what is inside a container leaks through its wall by itself — that is what the doorways are for, and it is deliberate. Assuming otherwise is the most common mistake people make with containers in every tool that has them.',
                'Your own files come in through three “bring in” nodes: Model (.glb/.gltf incl. Draco and Meshopt, .obj, .stl, .fbx — with its animations, which Play/Speed/Clip control), Video and Sound. Drag a file straight onto the canvas and the node arrives holding it; drop it onto a scene and it lands in that scene, already visible. On a phone, where there is nothing to drag, the ＋ beside the node’s file picker opens the same door. In a project on the server the file uploads and your collaborators get it; on a local canvas it stays in this browser.',
                'Webcam is the first real capture node: it asks for camera permission, shows a live preview on the node itself (with a visible message if access is denied or no camera is found), and its Frame output can be wired into a Plane’s Texture input to project the live feed onto geometry.',
                'The Monitor is the canvas\'s viewer window: wire any texture into its Source — a Webcam\'s or a Video\'s Frame — and watch it live while you keep wiring, TouchDesigner\'s operator viewer as a window. It only watches; scenes have the World window, the Scene button and /out.',
                'Microphone is the second: it shows a live level meter on the node itself, and its Volume/Frequency outputs update continuously for anything wired to read them.',
                'Work Status reads your local dev setup — recent sessions, worktree branches and dirty state, open PRs, recent deploys — and outputs a running count, a dirty flag, an open-PR count and a text summary. Local dev only; it 404s on a deployed server.',
                'Agent Run launches a real headless `claude -p` process from a wired Prompt and fires on a Trigger port changing value (not on it being truthy — same contract as the clock’s beat output). Its Status/Running/Result outputs update as the run progresses. Local dev only, and only inside a di.iiii checkout.',
                'A Timeline node (view.timeline) cuts clips on a frame-exact timeline: drag to move, drag an edge to trim, razor at the playhead, ripple later clips, retime a clip from 0.1x to 4x. Gaps are drawn as red hatching and cross-fades in amber, so an accidental hole in a cut is visible rather than silent.',
                'A Director node (view.director) is a timeline editor for code-authored pieces, moved out of algovrithm into the node editor on 2026-08-05 and generalised the same day — it takes the piece as input rather than being welded to one, so a future piece is a registration rather than a fork. For algovrithm it can retime and reorder its beats, edit each scene’s colour, fog and lights, and drop assets onto the timeline — the same panel the Director page inside Studio opens embedded in the piece, so this is a second way to reach it, not the only one. “Save to source” writes src/algoVrithm/sequences/index.js in place with its comments intact from either one.'
            ] }
        ],
        tags: ['raw', 'nodes', 'editor', 'experimental', 'nesting', 'webcam', 'microphone', 'work-status', 'agent-run', 'timeline', 'director', 'model', 'glb', 'video', 'sound', 'import', 'containers', 'doorways', 'ports', 'scene', 'example', 'getting-started', 'anatomy', 'made-of', 'crossing', 'projects', 'list'],
        updated: '2026-10-02'
    },
    {
        id: 'studio-node',
        category: 'Editing',
        title: 'The Studio node: an editor you can place in a graph',
        summary: 'Studio is one entry in the palette. Place it like any other node, enter it, and you find the panels it is assembled from — the same container idea you would use to build your own node later.',
        body: [
            'In the palette, Studio sits next to Colour, Browser and Cube. Placing it gives you a single card on the canvas. Entering that card — the “›” control on its header — takes you inside, where you find the nodes it is made of: a Scene, an Outliner, an Inspector, and Create. It is one node from the outside and a graph from the inside.',
            'Create (added 2026-08-18) is the panel that makes the scene usable: the same shapes, text and lights Studio’s own Create window offers — box, sphere, cone, cylinder, plane, torus, capsule, ring, text, group, portal, and the four lights — placed straight into the scene. It is the same list Studio uses, kept in one place so the two can never drift apart, and what it makes is a real object in the project: selectable, editable in the Inspector, undoable, and visible to everyone else in the space.',
            'This is the same shape TouchDesigner uses for a Component and Nuke uses for a Group: a container whose contents are a normal subgraph. That is the point of building it this way rather than hard-wiring Studio into the editor — the mechanism that makes Studio a node is the mechanism that will let you wrap your own patch into a palette item and place it beside the built-in ones.',
            { list: [
                'Every node in a scope now appears on the canvas, panels included. Previously a panel existed only as a floating window, so you could not select, move, wire or delete it from the graph, and a wire feeding a panel was invisible even though it was carrying a value.',
                'A panel window and its card are two views of one node: close the window and the card remains; open it from the Windows menu and the panel comes back.',
                'Studio’s panels start closed so that entering the node shows you its graph rather than three windows over it.'
            ] },
            'What is not there yet: Studio’s remaining panels — assets, code, share, projects — are still built in rather than nodes, because their bodies need a large amount of editor state that has not been re-plumbed yet. Two design questions are also deliberately still open: which of a container’s inner ports should show on the outside, and whether a saved palette item stays linked to the graph it came from or becomes a frozen copy.'
        ],
        tags: ['raw', 'studio', 'nodes', 'container', 'palette', 'nesting', 'touchdesigner', 'create'],
        updated: '2026-08-19'
    },
    {
        id: 'what-a-node-is-made-of',
        category: 'Editing',
        title: 'What a node is made of',
        summary: 'Walk into any node and read the same four things: what it takes and gives with the values going through it right now, what works those out, what puts the node on screen, and what is inside it.',
        body: [
            'Walking into a Cube used to show a blank canvas. Then it showed one sentence saying a Cube has no inside. Both answer “is there anything in here”, and neither answers the question people were actually asking, which is what the Cube IS. “what is it made of” — the control beside the “inside X” label, and a button on the canvas when the node you are in is empty — answers that one.',
            'It asks the same four questions of every node there is. Three are answered differently from node to node; the fourth is the only structural difference between a Cube and a container.',
            { list: [
                'What it takes and gives — every port, its type, and the value on it at this moment, taken from the same reading the scene is drawing with. Under each value is where it came from: down a wire (and from which card, with a control that takes you to it), typed on this node, or left at the port’s default.',
                'What works it out — whether its answers come from code, from its own window while that window is open, or from an Out door standing inside it. A container usually answers two ways at once, and the sheet names both.',
                'What puts it on screen — whether it stands in the scene, opens as a window over the canvas, or is drawn nowhere at all and exists only to feed other nodes.',
                'What is inside it — nothing, for anything made of code; or the count of what it holds, for a container you are standing in.'
            ] },
            'Two things it will tell you that nothing else does. A wire that is connected but carrying nothing reads as exactly that, rather than as a live wire — the node quietly falls back to its own value in that case, and now you can see it happen. And a doorway you placed but never wired reads “nothing wired in”, so you can tell at a glance which of a container’s doors are actually connected to anything.',
            'It only reads. Nothing on it changes the document, and there is no field to type in — changing a value is still the Inspector’s job. A value shown as “nothing” means the port is genuinely carrying nothing, which is a different fact from carrying zero or an empty word, and the sheet keeps those apart on purpose.',
            'And it can show you the code. Where a node is worked out or drawn, the sheet names the file and the exact lines — “Show the lines” opens them, real and unedited, fetched only when you ask. The pointing can never rot: a build step measures the real files and CI fails the moment an edit moves them, and if a running page and its code ever disagree the sheet refuses to show anything rather than show the wrong lines. Where one piece of code answers for several nodes at once — the five value nodes share one — it says so, so reading it once is reading all of them.'
        ],
        tags: ['raw', 'nodes', 'anatomy', 'ports', 'doorways', 'containers', 'made-of', 'learning', 'constructor', 'code', 'source', 'lines'],
        updated: '2026-08-19'
    },
    {
        id: 'the-constructor',
        category: 'Editing',
        title: 'The Constructor: a node made of nodes',
        summary: 'A container that wears whatever shape the nodes inside it build. Enter it, wire shapes into its Out door, walk out — it stands in the scene being that shape.',
        body: [
            'Every node used to be made of code — you could read the code, but you could not open the node and change what it is. The Constructor is the first node made of nodes. Its inside is its definition; its outside is the result.',
            { list: [
                'Place a Constructor from the palette (it sits with the other “make” nodes). Empty, it stands as a violet wireframe: shape goes here.',
                'Enter it. Place a Cube or a Sphere or a Plane — it appears in the scene behind your cards as you place it, and the Constructor outside is already wearing it. No wiring needed: everything you place inside contributes, like TouchDesigner’s flags.',
                'Each part keeps its own Position, Rotation and colour, so a snowman is two spheres with different positions — placed, not plumbed. For exact control, place an Out door and wire shapes into it (through a Merge for several): the moment a door exists, ONLY what reaches a door is worn.',
                'The inside is a workshop, not a room: the parts standing in it are not drawn as objects in the outer room — only what reaches a door is drawn. Standing inside, you see your parts; standing outside, you see the result.',
                'Everything stays live. Wire a colour into a part inside, and the worn shape outside changes with it; wire the clock’s Sin into a Sphere’s Radius and the worn shape breathes.',
                'Geometry is a value like any other — the violet port. Cube, Sphere and Plane each give their shape out as Geometry, and built shapes nest: place one Constructor inside another and wire the inner one’s port onward toward the outer door.',
                'Ask any Constructor “what is it made of” and the sheet answers like it answers everything: its doors, what they carry right now, and how many nodes are standing inside.'
            ] },
            'Limits, stated plainly: a worn shape carries colour but not textures or files yet; Model, Video and Sound do not give Geometry out; a feedback loop — two Constructors feeding each other — wears nothing rather than something arbitrary; and a runaway graph is capped at 256 pieces and 16 levels deep, so one wire cannot freeze the scene.'
        ],
        tags: ['raw', 'constructor', 'geometry', 'shape', 'merge', 'nodes', 'container', 'doorways', 'build', 'graph'],
        updated: '2026-08-19'
    },
    {
        id: 'scene-objects-and-picture',
        category: 'Editing',
        title: 'Wiring into a Scene, and a Scene as a picture',
        summary: 'A Scene takes Objects in by wire and gives its Picture out. Text and List give what they say, so they can feed a Scene, a Plane or another Text.',
        body: [
            'A Scene is still a place you can go into (›) and fill by hand. It can now also be fed from outside, the way TouchDesigner’s Render takes geometry in and gives an image out.',
            { list: [
                'Objects: wire any shape (a Cube, a Sphere, a Transform, a Merge) into the Scene’s Objects joint and it stands on the Scene’s stage. For several, chain them through Merge first: one joint takes one wire.',
                'Picture: the Scene’s Picture joint gives what its window shows, as a picture. Wire it into an Image, a picture operator or a Plane’s Texture. It is the same kind of picture a webcam gives, so anything that takes a webcam takes a Scene.',
                'Text gives what it says on its Content joint (right side of the same row). List gives its lines on Rows (one per line, heading by heading, empty lines left out) and how many there are on Count. Wire a Text into a Scene’s Title and the Scene is named by the note.'
            ] },
            'Limits, stated plainly: the Picture is there only while the Scene’s own window is open in the editor; a closed window draws nothing, so it gives nothing. The /out page and Studio do not give a Scene’s Picture yet. The picture is the size of the window.'
        ],
        tags: ['raw', 'scene', 'objects', 'picture', 'texture', 'render', 'text', 'list', 'wire', 'nodes', 'merge'],
        updated: '2026-10-02'
    },
    {
        id: 'nodes-settings-column-and-inside',
        category: 'Editing',
        title: 'Nodes: the settings column and inside a node',
        summary: 'Select a card and its column opens on the right — name, settings, ports with their live values, Open, and Delete at the bottom. Open a node and you see what it is made of at once: a List as a table, a Text as text, code as inputs, lines and outputs.',
        body: [
            'The right side of Nodes holds one thing at a time, beside the canvas and never over it: the selected card’s settings, the Outliner, Chat, Help, or a card’s reading (what it is made of). Opening one replaces whatever was there, and the canvas gives up the width and re-fits.',
            { list: [
                'The column opens a moment after a click, once a double-click can no longer be on its way, so a double-click always goes inside instead of landing in the column.',
                'The column, top to bottom: the node’s name (click it, or press F2, to rename) and its kind; its settings, when it has any beyond what is typed in the card; its ports, each with what is in it now and where it is wired from or to; Open; and Delete, pinned to the bottom. It is never empty. A Text’s words are typed in its card: click the text of a selected Text card.',
                'Open — double-click the card, press Enter, or the Open button — goes inside, every time. A container (Scene, Geo, Kiosk…) shows the nodes in it. A List opens as an editable table, a Text as a text editor, each with its ports down the sides. A maths, value or logic node opens as its inputs, its own settings above the platform’s lines that work it out (read-only — they are the same code for every project), and its outputs. A Cube or another shape shows what you placed in it above and its code below. A tool (Outliner, Library, Webcam…) fills the canvas.',
                'The strip under the bar says where you are: ← Back, the node’s name, its kind and its counts. Escape goes back too.',
                'On a phone the column is a sheet at the bottom, with Open first and Delete at the foot.'
            ] }
        ],
        tags: ['nodes', 'raw', 'settings', 'inside', 'editing'],
        updated: '2026-10-05'
    },
    {
        id: 'raw-windows-travel-with-the-canvas',
        category: 'Editing',
        title: 'Panel windows: travelling with the canvas, or pinned to the screen',
        summary: 'An unpinned panel window (Scene, Image, Browser, Monitor) lives on the canvas with its card — pan and it moves, zoom and it shrinks. Press ⌖ to pin one to the screen instead. Resize from any edge, and scrolling inside a window scrolls the window, not the desk.',
        body: [
            'Text and List have no window any more, on a computer or a phone: the card is where you read them and opening one is where you edit it (see “Nodes: the settings column and inside a node”).',
            'A panel node — Scene, Image, Browser, Monitor — is two views of one thing: the card on the canvas and the window that shows its panel. Unpinned, that window is placed in the same graph space as the card: panning the canvas carries it along, and zooming out shrinks it with everything else, the way a scene parked far from the rest of the desk stays reachable by panning to it rather than by scrolling a fixed sidebar.',
            { list: [
                'Press ⌖ to pin a window to the screen — it holds still at its current on-screen position and size while the canvas pans and zooms underneath it, the old behaviour. Press it again to release it back onto the canvas, where it keeps exactly where it was standing.',
                'Drag the title bar to move a window; drag any edge or corner to resize it, not only the bottom-right grip. Arrow keys on the title bar move it, arrow keys on the corner grip resize it — hold Shift for a one-pixel nudge.',
                'Scrolling inside a window\'s body belongs to that window: a Text note scrolls, a List scrolls, a Scene orbits. Scrolling on the canvas zooms the desk; on a touchpad a sideways two-finger swipe pans it instead of zooming. Ctrl/⌘ + scroll (and a touchpad pinch) zooms the desk from anywhere, including over a window.',
                'A card moves with the arrow keys too: the card you have tabbed to, or else the selected one, 10 steps a press and 50 with Shift, for when a drag is not the way: a keyboard, a switch, a hand that cannot hold a drag.',
                'On a phone every window stays pinned — the clamp that fits a wide default frame into a narrow screen is the whole layout there, and a window that travelled freely on the canvas would walk straight off it.',
                'A window that would open exactly on top of another one steps down and to the right, so four Lists opened one after another show four title bars, not one.',
                'A node\'s window opens below its card, never over it, also when the canvas moves a little as the first node lands. Positions you have saved stay as they are.',
                'Escape closes the window in front that you opened or clicked — one per press. Windows the project opened with stay, and Escape still leaves a level when no such window is open. Closing only hides a window; double-click its card to open it again.'
            ] }
        ],
        tags: ['raw', 'nodes', 'windows', 'pin', 'resize', 'zoom', 'canvas', 'editor', 'escape'],
        updated: '2026-10-21'
    },
    {
        id: 'raw-on-a-phone',
        category: 'Editing',
        title: 'Nodes on a phone: wiring with a finger',
        summary: 'The node editor is usable on touch — pinch to zoom, drag between ports to wire, and an All Nodes Example that puts the whole palette in one graph.',
        body: [
            'The graph editor was previously mouse-only in a way no amount of zooming could work around: starting a wire on an output port captured the pointer, so the release never reached the input port under your finger and no connection could be made. Dragging between ports now works the same way on a phone as on a desktop.',
            { list: [
                'Drag from an output port to an input port to wire them. You do not have to land exactly on the dot — the drop snaps to the nearest port that accepts that type, within a finger’s width, so a small miss still connects.',
                'Pinch with two fingers to zoom and pan the canvas at the same time. The zoom buttons in the bottom-left corner do the same thing in steps. A pinch never selects a card, even one your first finger lands on: a card is selected when one finger lets go of it. So a card you drag with a finger is not highlighted while it moves; it is selected, and its settings rise, when you let go. A mouse still selects on the press.',
                'Opening a graph fits it to the screen instead of dropping you at 100% somewhere inside it, so you can see the whole patch before choosing where to work.',
                'The ⤢ button fits every card, at whatever zoom that takes — on a phone a wide graph can land small, and pinching in from there is one gesture. Fits nobody asked for (opening, resizing) stop at a readable size and say "showing N of M".',
                'Resizing the window (or turning the phone) keeps the cards: a view you have not moved fits again; a view you panned or zoomed keeps the same point in the middle, and if no card is left on screen it fits.',
                'Which card is selected is yours alone. Selecting no longer writes to the project, so a click does not move anyone else\'s selection.',
                'Tap a wire to mark it, then tap Remove wire to delete it — the tap area is much wider than the line you see, so a stray tap never removes anything.',
                'Panel windows (Scene, Text, Browser, Image) shrink to fit the screen rather than running off the edge.'
            ] },
            'The overflow menu (⋯) has an All Nodes Example: one graph containing every node type the palette can create, with a clock driving a chain of maths into a pulsing sphere, a colour crossfade on a cube, and a breathing light. It is the quickest way to see what the node system can currently do — and it is deliberately honest about what it cannot: geometry, texture and signal outputs are declared on several node types but are not computed yet, so those ports are left unwired rather than connected to look complete.'
        ],
        tags: ['raw', 'nodes', 'mobile', 'touch', 'phone', 'example', 'editor', 'fit', 'resize'],
        updated: '2026-10-21'
    },
    {
        id: 'br-id-ge',
        category: 'Spaces & access',
        title: 'br_id_ge (կամուրջ): an Armenian XR rite — shown at Notations #2',
        summary: 'br_id_ge is a rite at /br_id_ge — cross the bridge, be read into Armenian letters, leave a chrome core. Shown at Notations #2, Jul 20 – Aug 2 2026, State Philharmonia of Armenia.',
        body: [
            'br_id_ge (կամուրջ, "bridge") is an Armenian XR rite that lives in di.iiii as a space — the same pattern as WCC and Beyond Form, routed through the normal public/private check. It was shown at Notations #2 (theme: "Rituals"), hosted by camp at the State Philharmonia of Armenia, Jul 20 – Aug 2 2026, with festival days Aug 1–2.',
            { list: [
                '/br_id_ge — the door: the entry page for the rite.',
                '/br_id_ge/rite — cross the bridge: your silhouette is read into Armenian letters, you answer one question, and you leave a permanent chrome core.',
                '/br_id_ge/field — the field: every core is one crossing, accumulated as a persistent record in the space.'
            ] }
        ],
        tags: ['br_id_ge', 'exhibition', 'linked-space', 'rite', 'notations'],
        updated: '2026-08-19'
    },
    {
        id: 'wcc-exhibition',
        category: 'Spaces & access',
        title: 'WCC: Women Creating Change — a virtual exhibition space',
        summary: 'WCC is an exhibition space at /wcc — a landing page plus a 3D gallery of participant artworks at /wcc/scene, the same pattern as br_id_ge.',
        body: [
            '“WCC: Women Creating Change” is a contemporary-art initiative supporting participants in turning personal experience into artworks, presented through a virtual exhibition — like br_id_ge and Beyond Form, it lives in di.iiii as a space like any other, routed through the normal public/private check.',
            { list: [
                '/wcc — the exhibition landing page: about text, session recaps, and the participating artists’ works with concept statements.',
                '/wcc/scene — the 3D gallery, the same works standing in a room you can walk through.',
                'Public when the wcc space is marked public (same server-verified isPublic check as any other space) — otherwise it falls back to the normal sign-in gate.'
            ] }
        ],
        tags: ['wcc', 'exhibition', 'linked-space', 'art'],
        updated: '2026-08-19'
    },
    {
        id: 'algovrithm',
        category: 'Spaces & access',
        title: 'algovrithm — a VR piece written in code',
        summary: 'algovrithm is a VR piece written in three.js/R3F code rather than made in Studio. /algovrithm introduces it; /algovrithm/scene is the piece.',
        body: [
            'algovrithm is a WebXR piece that lives inside di.iiii’s own code, as WCC does. Who may see it is decided the way it is for any space — the server says whether the algovrithm space is public — but that space holds no projects, and its address never opens one: /algovrithm is always the piece’s front door. What you walk into is not a project you edit in Studio. It is code, living in src/algoVrithm/, so it can do things the object model does not express (generative geometry, per-frame math, custom shaders).',
            { list: [
                '/algovrithm — the front door, and /algovrithm/scene — the piece, the same split as /wcc and /wcc/scene. The name is spelled lowercase and unpunctuated so that it is a legal space id exactly as written: unlike br_id_ge, whose URL keeps a styled name that has to be slugified down to the br-id-ge space, here the id, the URL and the label are one string with no seam between them.',
                'The front door is built from the concept and nothing else: the work’s name, the way in, the work moving, and the artist’s statement verbatim. Three rounds of cutting on 2026-08-04 removed three vocabularies rather than three decorations — the repo’s (src/algoVrithm/, startSec/endSec), the cutting room’s (a draggable timeline of the clip windows and their overlaps, a playhead, a running clock, timecodes on every beat), and finally the render pipeline’s (the beat names themselves — “Metaball field”, “Test pattern”, “Dispersion sphere” are techniques, and a list of them is a spec sheet however well it is set). What it costs is that a visitor cannot find out what the piece contains without entering it; the beats, their windows and their overlaps live in sequences/index.js and the director panel. A regression test asserts the page speaks no production vocabulary and reports no measurement. The page exists because entering costs a 1.6 MB renderer and a strobing piece that carries a photosensitivity warning, and neither should be spent on somebody who has only followed a link. It loads no three.js at all, opens on a held frame when the visitor’s system asks for reduced motion, and keeps one control — pause — because motion that starts by itself has to be stoppable.',
                'The picture behind the statement is the piece’s own shaders, running full-viewport on a bare WebGL context — not three.js, so the page still costs nothing to arrive at. Four of the seven beats are per-pixel fields (an exponential smooth minimum, a domain-warped fbm, a tent-filtered ramp, a limb term), which a 2D canvas cannot evaluate at all: the version before this one faked the metaball merge with radial gradients. Two departures from the piece are declared rather than hidden — the door views the halo’s ripples from 20m rather than the visitor’s 1.54m, because a fixed frame at eye height has every ring born outside it, and the monument’s camera is pitched 16° up, because the sphere’s top edge sits past a level gaze. The dispersion sphere also runs with its full-spectrum rainbow off: that knob is an authored exception to the work’s two-hue palette, and nothing on this page has been consented to. The 2D poster stays in the tree as the fallback for a machine that cannot compile the shaders, and a scrim between the picture and the text carries a measured contrast (15.5:1 for the prose) because two of the beats fill the frame with white.',
                'It plays itself — seven beats in 53 seconds, no controls to learn — and loops continuously, so it can be left running for a whole exhibition day and a visitor who walks up halfway through only has to keep standing there to see the opening. “Enter VR” / “Enter AR” appear only when the headset or phone actually reports support for that mode, and entering VR restarts the piece from the top.',
                'Changes between beats are cross-dissolves. Sequence windows overlap, each beat fades on its own envelope, and the scene blends its backdrop colour and fog across the handover, so one beat becomes the next without anything being laid over the top of it. The glitch veil that used to cover every handover with a wall of horizontal signal noise was removed on 2026-08-04 — it read as an effect applied to the piece rather than something happening inside it. TransitionVeil.jsx and its maths are still in the folder, unmounted, for the case where a crossing needs covering again.',
                'The piece carries a synthesized spatial score: every beat has sound placed in the room around the visitor (the scan beat’s machine tick circles the head, the metaball hums sit on the blobs’ own orbit ring and close in with them, the reel globe plays 31 positional reel tracks from their places on the shell, and the closing sphere’s colonnade flashes are heard stepping away from you column by column). The handover static went silent with the glitch veil it belonged to — a head-locked burst of digital garbage with nothing failing on screen is the loudest sound in the piece attached to nothing the visitor can see. No audio files — everything is generated, driven by the same playhead as the picture, and browsers require one touch, click or key before any sound is allowed to start.',
                'The front door carries the artist’s statement, verbatim and in the first person, set below the preview, as the whole of the page’s prose. That placement is the point: read the beats first and they are craft — strobe rings, hairline bars, 288 reels — and read the statement first and the same seven beats are the six gestures it names (scroll, swipe, refresh, wait, record, repeat) treated as the rituals of a generation that never had to cross between the physical and the digital.',
                'Because the piece is code, editing it means editing the files in src/algoVrithm/ — the Studio editor has nothing to open for this space.',
                'The authoring tools start hidden and open on H. Everything an author needs — the timeline, the scene and light controls, the placement handles, the “why is there no Enter VR button” message — is behind that one key, so the piece can be watched as an audience sees it without turning anything off. On a phone or tablet there is no keyboard to press, which is exactly the intent: what is left on screen is Enter AR and Full screen and nothing else.',
                'With the tools open the screen splits — the piece keeps the top 55%, the editor takes the bottom 45%, and neither sits on top of the other, so the part being worked on is never behind the controls working on it. Ctrl+Z (Cmd+Z on a Mac) undoes edits and Ctrl+Shift+Z redoes them; a whole drag of a handle or a clip edge counts as one undo rather than one per frame.'
            ] },
            'It is built as a timeline rather than one fixed scene: a single playhead runs 0→1, and each sequence claims an in/out window on it in src/algoVrithm/sequences/index.js. Windows overlap on purpose so handovers cross-fade instead of cutting, and each sequence declares its own backdrop colour and fog range which the scene blends between — without that, the near-white opening would hard-cut to the near-black beat after it, which in a headset is genuinely unpleasant.',
            'The playhead is advanced from the render loop rather than from a timer of its own. This matters in a headset: once an immersive session starts, the browser stops driving the flat page and the piece is drawn from the headset’s own frame callback instead, so a clock running on a page timer simply stops — the piece would render at full frame rate showing one frozen moment. Ticking it inside the render loop means one clock, running at whatever the display in front of you actually refreshes at.',
            'The scene and its lighting are edit-list data too, not code. A row carries a scene — colour, fog range, and an ambient fill level saying how much unlit air you can see — plus an optional list of lights: point lamps, or “glow” lamps that also show the lit air around the source. Both are editable from the director panel, reachable either embedded in the piece (the Director page inside Studio) or as a Director node on a canvas (moved there 2026-08-05) — the same panel either way, with swatch grids drawn from the piece’s own palette, a custom colour picker that reports what a choice breaks without ever blocking it, and drag handles for placing a light in the scene. Lights fade in and out with the row that owns them and the ambient level blends across a handover on exactly the same curve as the colour and fog, so nothing switches on at a cut.',
            'The panel saves, to one of two places, and it tells you which. On a machine running the dev server, Save writes the edits straight into src/algoVrithm/sequences/index.js — the single source of truth: git-tracked, reviewable, and what actually deploys. It writes in place, so only the fields that actually changed are rewritten and every other byte of the file is left exactly as it was, because that file carries a couple of hundred lines of reasoning about why each number is what it is, and a save that regenerated the list would delete all of it. A save with no edits in it changes nothing at all, so the button is safe to press to find out.',
            'Anywhere else — the deployed site, someone else’s laptop, a headset — Save keeps the timing on the space instead, and says “saved to this space ✓”. That is what makes the piece retimable by someone who is not running a dev server: open the Director on diiii.xyz, move the beats, save, and it plays that way there for everyone. Only the numbers a director actually moves travel (each beat’s start and length); the beats themselves, their scenes and the file’s reasoning stay in the code. The file remains what the piece IS and the saved timing says how this one space differs from it, so the two never fight: clearing the space’s timing always lands back on the file, and a deploy of new code does not wipe the retiming. Timing saved to a space does not travel to another one — send it on with Copy when it should become the piece everywhere.',
            '“Copy edit list” is still there for what neither save can do — rows added in the panel, which are new beats and therefore need code, and carrying an edit from one place to the repo. It regenerates the whole array, so it drops the file’s comments and any field it was not taught about; paste it over the file only when that is what you want.'
        ],
        tags: ['algovrithm', 'vr', 'webxr', 'three.js', 'linked-space', 'code', 'lighting', 'spatial-audio'],
        updated: '2026-09-23'
    },
    {
        id: 'di-cli-local',
        category: 'Getting started',
        title: 'Run di.iiii on your own machine',
        summary: 'One line installs di.iiii locally. Your work lives on your disk, and it keeps working with no internet.',
        body: [
            'di.iiii does not have to be somewhere you go. One line puts the whole thing on your own machine, with your spaces in a folder you own, and after the install it keeps working with no internet at all.',
            { list: [
                'macOS and Linux — curl -fsSL https://diiii.xyz/get | sh',
                'Windows (PowerShell) — irm https://diiii.xyz/get.ps1 | iex'
            ] },
            'Then type di up. It starts, opens in your browser, and you are in a Studio that looks exactly like the one online, with an empty Main Space waiting. di down stops it. di help lists the rest.',
            'One link opens it: http://diiii.localhost/ — the same link on every machine with di.iiii, and each one opens its own. A browser treats a .localhost name as safe, so the camera, the microphone and VR work there with no certificate. di status shows the link when it answers as this di.iiii and says why when it does not; di open opens it. On Linux, port 80 needs a one-time permission for di\'s own Node (di logs names it when it is missing). A phone or a headset cannot use this link — localhost always means the device in your hand — so they open the https name on the phones and headsets line that di status and di up print (the name in your certificate), or the address di up --lan shows.',
            'Your work is files. `di save my-show` writes one file — my-show.diiii — holding everything that space is made of: the scene, every edit ever made to it, the projects inside it, the images and models, and its light show — the fixtures, scenes, looks and MIDI map the lighting desk keeps for that space, without the wiring of the machine it was made on, so opening it never sends light at somebody else\'s rig. Copy it to a stick, email it, keep it for ten years; `di open my-show.diiii` puts it back, on this machine or anyone else’s. It is the same idea as a Blender file, with one difference worth knowing: a space is live, so there is nothing to lose by forgetting to save — di.iiii is already keeping it. Saving is how you get a copy you can carry, not how the work survives.',
            'You do not need the terminal for this. Every space on the Spaces page has a Save to file button, and Open a file sits next to + Create — the same file, either way. If a space of that name is already there, di.iiii asks what to call this one instead of refusing.',
            'A file remembers which di.iiii wrote it. An older file opens normally. A file written by a NEWER di.iiii is refused, with the reason, rather than opened halfway — because a half-opened file does not look broken, it looks fine and is quietly wrong.',
            'What arrives is di.iiii itself, plus the two exhibitions that live inside it — WCC at /wcc and algovrithm at /algovrithm — so they open on your machine with no internet, exactly as they do online. That is most of the download: di.iiii the program is about 15 MB, their video and photogrammetry are the rest. Your own spaces start empty and fill with your work; theirs are simply there to walk into.',
            'This is meant for a laptop at a venue with bad wifi, a studio that would rather not keep its work on someone else’s server, and anyone who wants the piece to still open in ten years. Offline is the normal state, not a broken one. Nothing is sent anywhere: the one outbound request is a version check, at most once a day, which gives up after three seconds and never blocks anything — and the page loads no fonts or scripts from anywhere else, down to the 3D text labels, whose font ships with the install.',
            'A local di.iiii wears a green border and a small LOCAL badge in the corner, with the address it is answering on. The dev tier at dev.diiii.xyz wears an amber one and a DEV badge. The live site wears nothing — so if there is no border, you are on diiii.xyz and anyone can see what you do next. It is there because two di.iiii that look identical are two di.iiii you will eventually confuse.',
            'Your work lives in a folder called .di in your home directory, deliberately kept apart from the app itself — so updating, rolling back, or removing di.iiii cannot touch it. di uninstall says as much, and leaves your spaces where they are.',
            { list: [
                'di new NAME — start a new space',
                'di save SPACE — save one space as a single file you can carry anywhere',
                'di open FILE — open a file someone saved, here',
                'di spaces — what is in this di.iiii',
                'di backup — writes your whole di.iiii to one file you can carry to another machine',
                'di restore — reads one back in',
                'di update — installs the newest version, and never touches your work; di update --rollback returns to the one before',
                'di update --from FILE — updates from a file on this machine, for a venue with no network',
                'di autoupdate on — on Linux, takes every new build of its channel by itself (a check every 5 minutes). It waits while the light desk lights a rig (a cue list that plays by itself counts too), and installs at the first check after the desk goes dark. It sees only lights that answer the desk: with others, switch it off for the show. di autoupdate status says what the last check did; di autoupdate off stops it. If two updates are asked for at once, the second waits for the first and then says what happened.',
                'di restore --snapshot — the copies di.iiii takes of your work by itself, before an update that changes how it is stored',
                'di status — what is running, on which address, whether the room can reach it, and how much space your work takes',
                'di service install — on Linux, hands the server to systemd: it starts at login and is started again within seconds if it ever stops without being asked (a crash, a stray kill). di down still stops it for good; di service remove undoes it',
                'di up --lan — answers on this wifi too, so a phone in the room can open it (the lighting desk’s Touch page, for one). Auth is off on a local di.iiii, so this means anyone on that network can edit — di up says so every time, and it lasts for that start only: the next di up is back to this machine alone',
                'di doctor — what this machine can and cannot do, and what to install if something is missing',
                'di mcp — hands this di.iiii to Claude, or any other agent that speaks MCP'
            ] },
            'Before an update changes anything, the new version opens a COPY of your work and checks it can read it — if it cannot, the update stops and you are still on the version you were. And when an update changes how the work is stored, di.iiii keeps a copy of it first, so going back is always possible: di restore --snapshot lists them. Going back to a version too old to read your work is refused rather than done, because that would not fail, it would quietly misread it.',
            'It does not need admin rights, and it does not ask for a password. It runs as a single ordinary program, and if there is no suitable Node it quietly fetches its own rather than sending you away. It always installs as that ordinary program, never as a container, so the surfaces that talk to your own tools (the agent board, a Claude installed on this computer) can reach them.',
            'A local space can be linked to one on diiii.xyz: di link connects the two, and di sync compares them — what each side has that the other has not, and whether sending work either way would be safe or refused, as it is when both sides have changed. It only looks: it writes nothing on either side. To carry work between them, use di save and di open, di backup, or Save to file on the Spaces page.',
            'A space can also be shared with another artist\u2019s di.iiii directly, over the same wifi, with no internet and no account in the middle — see \u201cTwo artists, two machines, one space\u201d.',
            'If you own a domain, an install can answer on a name of your own with a real certificate: put the certificate at ~/.di/tls/cert.pem and its key beside it, and di up serves https on the name written in the certificate. That padlock is what a browser wants before it will give a page the camera, the microphone, Web MIDI or XR — none of which a phone gets over plain http, however local the machine is.',
            'Phones and headsets in this place: on the local home, the Wifi button (or http://diiii.localhost/#join) shows that https name as a QR code, for a phone, a headset or a guest\u2019s laptop that has no di of its own. It draws the code only when it is real: a certificate is there, this start is di up --lan, and the name points at this machine as this machine looks it up. Otherwise it says which of those is missing and the setting or command that fixes it. Auth is off on a local di.iiii, so whoever scans it can edit; di up --lan --guests gives each guest their own sandbox instead.'
        ],
        tags: ['install', 'local', 'offline', 'cli', 'di', 'self-host', 'venue', 'backup', 'https', 'certificate', 'diiii.localhost', 'link', 'address', 'qr', 'phone', 'headset', 'guest'],
        updated: '2026-12-07'
    },
    {
        id: 'wifi-door',
        category: 'Getting started',
        title: 'Open your install on the wifi',
        summary: 'One press opens this install to the people in the room, on its own name with a real certificate; one press closes it.',
        body: [
            'An install that has a name (di name) can be opened to the wifi for guests. On the local home, press Wifi (or run di wifi): a door opens on this machine\u2019s wifi address, with the install\u2019s own certificate, and the panel shows a QR code. A phone, a headset or a laptop scans it and gets the padlock, so the camera, the microphone and WebXR work.',
            'A visitor is always a guest: their own sandbox and the open space, never your spaces. You, at this machine, stay the owner. The door answers the install\u2019s own name only; any other name gets a refusal.',
            'Another di can follow a space from you: di follow <space> --from <name> (the name is the first part of the address, shown on the panel). Following needs the space\u2019s own key from di invite; the wifi door hands out no keys.',
            'Close it with Close door (or di wifi --stop). After a restart the install is private again and points its name home by itself within a minute, so an old link stops answering instead of leading nowhere; the name and certificate stay, so the wifi door is one press away. If the wifi address changes (a new router lease), the door follows it within ten seconds.',
            { list: [
                'di wifi \u2014 open the door, print the name, the link and the follow line',
                'di wifi --status \u2014 is it open, and where',
                'di wifi --stop \u2014 close it'
            ] },
            'Limits: the door needs a free port (443, else the install\u2019s port plus one). Some routers drop a name that points at a private address; the phone then cannot open it, and the router needs one setting (see the plan, section 11). The name must be claimed first with di name.'
        ],
        tags: ['wifi', 'wifi door', 'guest', 'qr', 'name', 'install', 'phone', 'di wifi'],
        updated: '2026-10-28'
    },
    {
        id: 'home-buttons',
        category: 'Getting started',
        title: 'Your own buttons on the home page',
        summary: 'Put a button for anything with an address on di\u2019s home page: a lamp, a radio, a page on another machine in your network.',
        body: [
            'On the local home, press + at the end of the top row, give a name and an address, and press Add. The button stands beside Tools, Studio and Wiki from then on; pressing it opens the address in the same tab, and Back brings you home (the phone app opens it in the phone\u2019s browser). + again lists them, each with Remove.',
            'On a hosted di.iiii the same + is at the top of Spaces, for an admin. Each di.iiii keeps its own list: a button added on your own machine is not on the hosted site, and the other way round.',
            'Who sees them: on your own machine, only you, at that machine. On a hosted di.iiii, every admin, the addresses too. An address can hold a key (the part after ?), so guests and other devices on the wifi get no buttons and no list, and di never writes an address to a log. An address on your home network opens only from a device that can reach that network.',
            { list: [
                'di door \u2014 the buttons on this install, each address without its key',
                'di door add Lamp < address.txt \u2014 add one; the address is read from standard input, never from the command line',
                'di door rm Lamp \u2014 remove it'
            ] },
            'Limits: a name of 1 to 24 characters, an address that starts with http:// or https:// and holds no user name or password, 24 buttons. The di command works on your own install only.'
        ],
        tags: ['home', 'button', 'link', 'address', 'door', 'di door', 'network'],
        updated: '2027-01-02'
    },
    {
        id: 'tools-room',
        category: 'Getting started',
        title: 'Tools: every tool, seen, tried and read',
        summary: 'At /tools every tool di.iiii has is one card: watch it run, open it without an account, and see what it is made of.',
        body: [
            'Open /tools and everything di.iiii does is there, one card each, grouped the way you would look for it: walk, build, nodes, light & projection, carry & share, together, for agents.',
            'Each card shows the tool itself. Rest on a card (or tap its live button on a phone) and its picture becomes the real thing running \u2014 the scene, the canvas, the desk \u2014 one card at a time, so a page of cards never asks your phone for more than one. Until then you see a real screenshot of it. A tool that has no picture on the web, such as the di command, shows what it prints.',
            'Try opens the tool ready to use with no account, in the Open Space or in your own sandbox. Where something is needed first \u2014 signing in to publish, a folder and a script for a page \u2014 the card says so plainly, in place of the button.',
            'Show lists public works made with the tool. Made with names the libraries under it, each at its own site; Source names the files in the public repository; the wiki link opens the article about it. Where says whether it runs on the web or on a di.iiii on your own machine \u2014 the lighting desk, the machine under the projector, the rig and the agent door live there, in the room with the hardware.',
            'Under the cards, What we use lists every library, runtime, protocol and service the program is built from, with its version, what it does here, its licence and its own link. di.iiii is built like a kit: each part loads only when a piece uses it, and the page prints its own measured weight as the example.'
        ],
        tags: ['tools', 'kit', 'studio', 'raw', 'nodes', 'light', 'projection', 'perform', 'desk', 'local', 'libraries', 'licences', 'source'],
        updated: '2026-09-28'
    },
    {
        id: 'guests-in-the-room',
        category: 'Spaces & access',
        title: 'Letting a room work without handing over your spaces',
        summary: 'di up --lan --guests: visitors get their own space and the open space, and nothing of yours.',
        body: [
            'A local di.iiii on the wifi used to have one setting: auth off. Everyone who opened the address was, to the server, you — your spaces, every delete button, the admin page. Fine for five people you know; not something to leave open in a room.',
            'di up --lan --guests turns auth on for everyone except the person at the machine. A visitor arrives as a guest exactly as they would on diiii.xyz: their own sandbox space and the shared open space, editor there and nowhere else. Your spaces are not listed, a private one answers 403, and so does the admin page.',
            'You are not asked to sign in on your own laptop, because a local di.iiii has no accounts to sign in to. The address the request came from decides: anything arriving from this machine is you, and everyone on the network is a guest.',
            'It lasts for that start only, like --lan itself. The start prints which of the two is true tonight.'
        ],
        tags: ['guests', 'lan', 'room', 'local', 'access', 'workshop'],
        updated: '2026-10-21'
    },
    {
        id: 'following-a-space',
        category: 'Spaces & access',
        title: 'Two artists, two machines, one space',
        summary: 'di invite and di follow: a space that lives on two di.iiii at once, with edits travelling both ways.',
        body: [
            'Two people with di.iiii on their own laptops can work in one space. One of them opens it: di invite my-space prints a single line. The other types it: di follow my-space --from <address> --key <key>.',
            'From then on the room and every project inside it are the same on both machines, and an edit made on either appears on the other — measured at a few hundredths of a second across a wifi. Both keep the whole work on their own disk; this is not a screen share.',
            'The key is for that one space, gives editor rights and nothing else, and can be taken back: di invite my-space --revoke. To keep it out of a shell history, pipe it: echo <key> | di follow my-space --from <address> --key -',
            'di follows says what is being carried and whether it is keeping up. di unfollow stops it and deletes nothing — the copy you have stays exactly as it is.',
            'Two things it deliberately will not do. It refuses to follow into a space you already have, unless you say --into and mean it, because ids are short words and joining two people\u2019s work is not undoable. And it never carries a whole-scene replacement — a snapshot restore on one machine does not overwrite the other; that is a conversation, not an edit.',
            'A project’s files travel too, both ways: an image, a video or a model added to a project on either machine is carried to the other, one file at a time, and checked against its name before it is kept. Two kinds do not travel yet — files placed straight in the space’s own scene rather than in a project, and older files added before files had checkable names. Both stay on the machine where they were added; di follows counts the older ones, and adding one again sends it.',
            'What happens to a project travels too. A project renamed on either machine is renamed on the other (if both renamed it, the host\u2019s name wins). A project the host puts in the trash goes to the trash on your machine too \u2014 never deleted: it stays there for 30 days, and when the host takes it out of the trash it comes back on yours. A project the host makes private is private on yours. A project the host moves to another space moves on yours as well, when you follow both spaces; if you follow only the one it left, it stays where it is on yours. Three things only the host\u2019s owner can do, so they do not travel from you to the host: trashing a project, moving it, and making it private \u2014 di follows says so. And a follow never empties your copy: if the host trashes every project you hold at once, nothing is trashed and di follows tells you.',
            'A MANAGE KEY lets those three travel back. The host\u2019s owner can give one follow a key that may also trash, restore, make private and move the projects of that one space: di invite my-space --manage on the host (on a hosted di.iiii, only from the owner\u2019s signed-in session \u2014 never with a token). With it, a project you trash, restore or make private on your machine is trashed, restored or made private on the host; a project you move between two of the owner\u2019s spaces you follow with manage keys moves on the host too \u2014 only where nobody new would see it (otherwise the owner moves it, signed in). A manage key lasts 90 days (di follows warns two weeks before), and is only ever sent over https. It never deletes anything for good (the host\u2019s trash keeps it 30 days), never makes anything public, never touches the space\u2019s own settings, and the host stops a key after 10 trashes or moves in an hour. di follows shows each follow\u2019s key (key: manage or key: edit). On the host, di invite my-space --actions lists everything the keys did; di invite my-space --undo <key id> takes a key back and undoes everything it did, in one step.'
        ],
        tags: ['follow', 'invite', 'collaboration', 'local', 'two machines', 'sync', 'files', 'images', 'models', 'trash', 'rename', 'move', 'manage key'],
        updated: '2026-10-07'
    },
    {
        id: 'keeper-node',
        category: 'Editing',
        title: 'The Keeper: a language model as a node',
        summary: 'Point a Keeper node at a model — one on this machine, or a box on the same network — and its answer becomes a value the rest of the graph can use.',
        body: [
            'Add a Keeper from the palette (category Agent — or search for local, llm or llama) and it opens as a window with a prompt box. Set an Endpoint and a Model in the window itself, ask it something, and the reply appears in the panel.',
            'The Keeper is pointed at an endpoint rather than signed in to an account. You give it a URL and a model name; nothing runs as you, and no key is stored. That means it works with a model on your own machine, and it works with no internet at all — which is the situation it was built for.',
            { list: [
                'Endpoint — a chat URL. A bare host is enough: http://127.0.0.1:8099 is the keeper that `di keeper get` puts on this machine, http://127.0.0.1:8090 is where a llama.cpp or LM Studio you started yourself answers, http://localhost:11434 is Ollama, and the node completes either for you — Ollama\'s chat path is tried first and the OpenAI-style one second, so you never have to know which kind of box it is. An OpenAI base URL, the address ending in /v1 that llama.cpp, vLLM and LM Studio give their clients (http://127.0.0.1:8090/v1), is completed to its chat route too. Anything with a longer path is used as given.',
                'Model — the model name that server knows, for example qwen3.',
                'System — an optional instruction that shapes every answer.'
            ] },
            'It speaks to Ollama and to any OpenAI-compatible server, because both accept the same request. If a reasoning model wraps its working in <think> tags, that part is dropped and only the answer is shown. If the reply was cut off mid-sentence the panel says so rather than presenting a fragment as complete.',
            'Two ports carry the result into the graph: Reply (the text) and Busy (true while it is thinking). Wire something into the Prompt port and the graph asks the question instead of you — the box then shows what it was asked and becomes read-only.',
            'If the keeper cannot be reached the node says so. A browser will also refuse a call to a local model that has not been told to allow this page, so a model box may need its allowed origins set before it will answer.'
        ],
        tags: ['raw', 'nodes', 'keeper', 'agent', 'llm', 'local', 'offline', 'ollama', 'llama.cpp'],
        updated: '2026-10-07'
    },
    {
        id: 'the-toybox',
        category: 'Editing',
        title: 'The toybox: a room on a phone',
        summary: '/{space}/make/{project} opens a project as one full-screen room with four words under it — add, colour, photo, talk. The same project the node editor shows, under a lid a child can hold.',
        body: [
            'Made for a summer day camp, where five children aged 10 to 17 were building 3D rooms on their own phones. The node editor is a workshop bench, and on a 390px screen it is eight stacked window bars and a node graph at 34% zoom — with the thing being made nowhere on the screen. The toybox is the same project with a different lid: the room fills the screen and is tappable, and four words sit under it, Armenian first and English beneath. Add puts one of five shapes on the ground in front of you; colour paints what you tapped, from nine; photo takes a picture from the phone and stands it in the room; talk opens the chat, here or with everyone in the space.',
            'Nothing new is stored. It is the same project, the same op layer and the same renderer the node editor uses, so a mentor opening /{space}/raw/projects/{project} sees every object a child made, signed by name — the toybox asks for a first name once, and that is the name on the work.',
            'One address shape only: /{space}/make/{project}. There is no list page and no default — a child follows a link a mentor wrote down, because an address that guessed which project you meant could open the wrong child\'s room. A bare /make is not the toybox: no project is named in it, so there is nothing for it to open, and the page says so and points here. It sits behind the same gate as the node editor, so an invite that opens the space opens its toybox too.'
        ],
        tags: ['make', 'toybox', 'phone', 'camp', 'children', 'raw', 'project'],
        updated: '2026-10-29'
    },
    {
        id: 'math-and-route-nodes',
        category: 'Editing',
        title: 'Math and Route: one card, a menu of operations',
        summary: 'Arithmetic is one node with an Operation menu, not eight nodes — and Gate and Switch are one node called Route.',
        body: [
            'Add a Math node from the palette and it arrives as Add. Open the inspector and the first thing on the sheet is Operation: Add, Subtract, Multiply, Divide, Modulo, Power, Sin, Absolute. Pick one and the card renames itself to match, so the canvas still reads at a glance — a graph of cards all saying "Math" would tell you nothing.',
            'The two ports never move. Whatever operation you choose, the wires stay where you put them: A and B on the left, Result on the right. Sin and Absolute read only A, and say so by labelling the other port Unused rather than hiding it — a port that disappears takes your wire somewhere you cannot see it.',
            'The operation also decides what an unwired port is worth. A bare Multiply is 1 and a bare Add is 0, the same as they always were, because each operation carries its own defaults.',
            'Route is the same idea for the two nodes that choose which value speaks. In its Gate operation, Value passes through while Open is true and carries nothing at all when it is false — a closed gate is an unplugged wire, not a zero, so whatever is downstream falls back to its own value. In its Switch operation, Pick chooses between A and B, and any kind of value passes: colours and vectors as readily as numbers.',
            'If you rename a card yourself, that name is yours — changing the operation will not overwrite it.',
            'Some neighbours deliberately stayed as their own cards. Compare, Logic, Extremes and Round each answer several questions at once through several outputs, so they are already families; an operation menu could only ever answer one of them at a time. Mix, Clamp and Range take a different set of inputs, and folding them in would put ports on the card that most operations ignore.',
            'Projects made before this change open exactly as they were. An old Add node becomes a Math node set to Add, with its wires attached to the same values, and the numbers it feeds downstream do not move.'
        ],
        tags: ['raw', 'nodes', 'math', 'logic', 'operator', 'gate', 'switch', 'add', 'multiply', 'numbers'],
        updated: '2026-09-01'
    },
    {
        id: 'midi-in-node',
        category: 'Editing',
        title: 'MIDI In: a controller as a node',
        summary: 'Plug in a MIDI controller and its keys and knobs become numbers the graph can use.',
        body: [
            'Add a MIDI In node from the palette. It asks the browser for MIDI access, lists what is plugged in, and shows each message as it arrives so you can see the node is really hearing your controller.',
            'Pick a Device, or leave it on "First available". Pick a Channel, or leave it on "All channels" — a controller set to a channel the node is not listening on looks exactly like a broken cable, so listening to everything is the default.',
            'Four ports carry what it hears: Note and Velocity from keys and pads, CC and Value from knobs and faders. A key you release reports velocity 0 rather than going blank, because that is what a released key means.',
            'The fifth port, Trigger, counts up by one on every message. Watch it change rather than trying to catch a pulse — that is how a node downstream knows something happened, even between frames.',
            'This needs Chrome or Edge; Safari and Firefox have no Web MIDI and the node says so instead of sitting blank. A controller plugged in after you opened the page appears on its own, without a reload.'
        ],
        tags: ['raw', 'nodes', 'midi', 'device', 'controller', 'performance'],
        updated: '2026-08-08'
    },
    {
        id: 'midi-out-node',
        category: 'Editing',
        title: 'MIDI Out: the graph plays your gear',
        summary: 'Wire numbers out to a synth, a sampler, or a lighting desk that speaks MIDI.',
        body: [
            'Add a MIDI Out node from the palette. It asks the browser for MIDI access and sends to every connected device; its Status port says what it is doing, so a Text panel wired to Status is an honest meter.',
            'Notes: while Trigger is on, the note is held. The moment Trigger rises the node strikes Note at Velocity; the moment it falls it releases exactly the note it struck, even if Note has moved since. A Button, a Compare, a Toggle — anything true-or-false — makes a good Trigger.',
            'A Trigger that stays on but keeps changing — MIDI In\'s rising count, a Counter — re-strikes on every change. That is the same idiom the rest of the canvas uses: something happened because the number changed.',
            'Knobs: whenever Value changes it leaves as a control change on the CC number. Wire an Oscillator through Range into Value and a filter sweeps itself. Nothing is sent while Value merely stays what it was.',
            'Channel picks the MIDI channel (1-16). This needs Chrome or Edge; Safari and Firefox have no Web MIDI and Status says so instead of sitting blank. Devices plugged in later appear without a reload.'
        ],
        tags: ['raw', 'nodes', 'midi', 'device', 'synth', 'lighting', 'performance'],
        updated: '2026-08-21'
    },
    {
        id: 'dmx-out-node',
        category: 'Editing',
        title: 'DMX Out: the graph lights the room',
        summary: 'Wire numbers out to real lamps — either through di.iiii\'s own lighting desk, or through a vizzz box on your network.',
        body: [
            'Add a DMX Out node from the palette and choose which rig it speaks to. There are two, and the node says which one it is on.',
            { list: [
                'The lighting desk — di.iiii\'s own desk at /light, and what a new node picks. The rig, the scenes and the effects are already there; the graph is simply another pair of hands on it.',
                'A vizzz node on the network — the small box wired straight into your DMX rig, given by address. This is what the node always did, and a graph you made before the desk existed keeps doing it: a node that names a host stays on its box.'
            ] },
            'On the desk, the panel says what the desk actually holds — how many fixtures are patched, how many scenes are saved, which look is up, whether an effect is running, and whether output is on. That sentence is also the Status port, so a Text panel wired to Status is an honest meter. “Open the desk” opens the desk itself in a new tab.',
            'Master dims the whole rig: whenever it changes, the new level goes out. Value at Channel sets one DMX channel the same way — wire an Oscillator through Range into Value and a lamp breathes on its own. Wires carry 0 to 1, as everywhere on the canvas; the node turns them into DMX bytes.',
            'Scene is the desk\'s own port, and the strongest one: send a scene\'s name — the words you wrote on the desk — or its id, and the whole look is recalled with its fade. One string on a wire does what a hundred Channel and Value pairs could not. A name the node has not seen yet makes it re-read the desk\'s library and try again, so a scene saved a minute ago still fires.',
            'The same port reaches a project\'s own looks. When the word names no scene on the desk, the node looks among the desk\'s looks — the ones the Cards page put there for this project — and fires the one with that name or id, so a wire carrying “peak” plays the project\'s peak. A scene with the same name still wins, and a word that names neither fires nothing.',
            'Blackout kills the lights the moment it rises, ahead of anything else queued. A Button, a Compare, a Toggle — anything true-or-false — makes a good Blackout. The two rigs differ in one way worth knowing: on a vizzz node, blackout is a single blow and the rig recovers as soon as new levels arrive. On the desk it is a STATE — it stays down until it is lifted — so the node sends the falling edge too, and the lights come back when Blackout goes false.',
            'Nothing is sent for a value that merely stays what it was, and fast wires are paced so neither a small box nor the desk is asked sixty times a second.',
            'Both rigs need a di.iiii running on your own machine, for different reasons. The desk only exists on a local di.iiii (`di up`, or npm run dev) — a hosted diiii.xyz has no desk in it, and the panel says so rather than going quiet. A vizzz box speaks http, and a https page is not allowed to reach it — the panel says that too. On a hosted tab the node is honest and idle; on your own machine it lights the room.'
        ],
        tags: ['raw', 'nodes', 'dmx', 'artnet', 'light', 'lighting desk', 'scene', 'look', 'device', 'performance'],
        updated: '2026-10-13'
    },
    {
        id: 'osc-dmx-in-nodes',
        category: 'Editing',
        title: 'OSC In, OSC Out and DMX In: talk to the other show machines',
        summary: 'Hear and send OSC to TouchDesigner, Resolume, QLab, VCV Cardinal or a console, and read a lighting console\'s faders, through the di.iiii on your own machine.',
        body: [
            'A web page cannot open a network socket, so these three nodes ask the di.iiii running on your own computer (`di up`, or npm run dev) to do it for them. On a hosted tab there is no such di, and each node says “No local bridge” (or that there is no desk) instead of sitting blank.',
            'OSC IN. Set the Port it listens on (8000 by default; any number from 1024 to 65535) and, if you like, an Address Filter: an OSC address pattern such as /fader/* or /layer?/clip[1-3] or /{go,stop}. Empty hears every address. Address and Value are the latest matching message — Value is its first argument: a number, a word, or true/false. Signal is a rising count of matching messages, so a Counter or an OSC Out Trigger sees each one. Messages already waiting when the node opens are shown, not counted, so opening a project does not fire its cues. Bundles are opened. The node reads twenty times a second.',
            'OSC OUT. Set Target Host and Target Port in the card. A message goes out at Address whenever Value changes — at most fifty a second, the newest value winning — and nothing is sent while Value stays the same. Trigger sends the message again: on its rising edge, and whenever it changes while held (MIDI In\'s and OSC In\'s rising counts). A Trigger with nothing on Value sends the bare address, which is a whole command to QLab (/go). A list on Value is one argument per item. Numbers go as 32-bit floats; choose Whole number for receivers that want integers.',
            'Where OSC Out may send: an address on this computer (127.0.0.1) or on a private network (192.168…, 10…, 172.16–31…, 169.254…). Public addresses and broadcast addresses are refused, and Status says why.',
            'Another machine on the network: OSC In hears only this computer until di is started with di up --lan; then it hears the network. OSC Out reaches the network either way.',
            'DMX IN. Your console sends Art-Net or sACN to this di.iiii\'s lighting desk; switch that on under Setup → Input on the desk and add the universe there. Then give DMX In a Universe (1 is the desk\'s U1: Art-Net 0:0:0, sACN universe 1) and a Channel (1–512), and Value is that channel from 0 to 1 — the same range DMX Out takes back. If the signal stops, Value holds the last level it read and Status says so; nothing drops to zero because a cable was pulled.',
            'Measured on the loopback (scripts/osc/osc-loopback-rehearsal.mjs, three runs of 1000 messages each way, one every millisecond): every message heard, in order, and every message sent arrived byte for byte; readable about 1.3 ms after it was sent. A burst of thousands of messages with no gap can still overflow the computer\'s receive buffer and lose some. Not yet tried against a real TouchDesigner, Resolume, QLab or console.'
        ],
        tags: ['nodes', 'osc', 'open sound control', 'udp', 'dmx', 'artnet', 'sacn', 'console', 'touchdesigner', 'resolume', 'qlab', 'cardinal', 'device', 'performance', 'network'],
        updated: '2026-10-21'
    },
    {
        id: 'flash-guard-node',
        category: 'Editing',
        title: 'Flash Guard: no more than three flashes a second',
        summary: 'Put a Flash Guard between any number and a light or a picture, and it never lets more than three flashes a second through.',
        body: [
            'Fast light can cause seizures in people with photosensitive epilepsy. The web\'s accessibility rule (WCAG 2.2, success criterion 2.3.1, “Three Flashes or Below Threshold”) says nothing may flash more than three times in any one second. A flash is a pair of opposite changes — up then down, or down then up — of 10 % of full or more.',
            'Wire the number that drives a light — into a DMX Out Value or Master, a Laser\'s Level, a picture\'s brightness — through a Flash Guard. While the number changes slowly, or by less than 10 %, it passes untouched. When it would flash a fourth time inside a second, the Guard holds the light where it is, a little short of the change, until an older flash has left that second; then it lets the next change through. A 10-a-second strobe comes out as three flashes a second.',
            'Rate is how many times a second the incoming number flashes. Limited is true while the Guard is holding the light back, and for a second after: wire it into a Text panel or a lamp of its own, and the operator sees when the Guard acted.',
            'Full says what “full” means on the wire: 1 for the usual 0 to 1, 255 if the wire carries bytes. Limit can be made stricter — 2, or 1 — but never looser: anything above 3, and an empty, zero or wrong Limit, counts as 3. There is no switch that turns the Guard off.',
            'The Guard counts the same way the venue checks do (scripts/measure/flashrate.cjs and scripts/place/scenes_flash.cjs measure a lighting file with the same code). What it does not know: WCAG excuses changes where the darker side is very bright, and the Guard counts those too, so it is stricter there. It does not see colour, so WCAG\'s separate rule for saturated red flashes is not checked. It guards one number: two lamps flashing out of step, or a whole picture, each need their own Guard.'
        ],
        tags: ['raw', 'nodes', 'flash', 'strobe', 'safety', 'wcag', 'accessibility', 'light', 'dmx', 'performance'],
        updated: '2026-10-21'
    },
    {
        id: 'mesh-in-out-nodes',
        category: 'Editing',
        title: 'Mesh In and Mesh Out — screens and phones in sync',
        summary: 'Mesh Out publishes a value to every other screen and phone in the same group; Mesh In hears it, with who sent it and when.',
        body: [
            'Mesh Out and Mesh In speak to the mesh: a live hub on the di.iiii server where every screen and phone in one group hears what the others publish. Nothing to install — any browser that opens the project can join.',
            'Group names who meets. Leave it empty and the node uses this project’s own group, so every screen and phone that opens the same project meets there. Type a name to meet across projects. Channel names what is being said, so one group can carry several values at once; Mesh In listens to one channel.',
            'Mesh Out publishes its Value on its Channel whenever Value changes — at most once per Interval (200 ms by default, which is five times a second; anything under 50 ms is raised to 50). If several values arrive inside one interval, the latest is the one that goes out. While the link is down nothing is sent and nothing is kept for later; when the link comes back, the current value goes out once.',
            'Mesh In gives the latest Value, who sent it (From) and when the server passed it on (Time, in milliseconds), and Signal counts one more for every event, so a Counter or a Trigger can react to each one. Min and Max, when Min is below Max, only let numbers in that range through; Allowed is a comma list of the only values let through; Max Length refuses longer text. A refused value is dropped and the Status says why.',
            'Both nodes say Up (1) while the link is up and 0 while it is down, and Status says how many others are in the group. A dropped link is tried again after 1 second, then 2, 4, 8, and every 10 seconds after that.',
            'Each Mesh In and Mesh Out holds its own link, so a Mesh In hears a Mesh Out on the same page too, which makes one tab enough to try it. The server passes an event to everyone in the group except the link that published it. Up to 64 links can share one group.'
        ],
        tags: ['raw', 'nodes', 'mesh', 'phone', 'screens', 'sync', 'remote', 'wall', 'device', 'network'],
        updated: '2026-10-21'
    },
    {
        id: 'recorder-and-still-nodes',
        category: 'Editing',
        title: 'Recorder and Still — keep what the show looked like',
        summary: 'Recorder records a picture, and a sound if you wire one, to a WebM file between Start and Stop; Still saves one PNG of a picture. Both land in the project’s files.',
        body: [
            'Add a Recorder in the node editor and wire a picture into its Picture socket: a Scene’s Picture, a Picture Out, or a camera’s Frame. Press Start to record and Stop to finish, or wire signals into Start and Stop — a Button, a Trigger or a Timer — so the show records itself. Holding a signal high starts once; it has to fall and rise again to act again.',
            'The file is a WebM video. Recorder asks the browser for VP9 first, then VP8, then any WebM it can write, at 6 Mbps and 30 frames a second. When it stops, the file lands in the project’s files, named after what fed its picture and the moment recording began, for example recording-scene-2026-10-21T14-03-07.webm. On a project that is not saved to a server, the file stays in this browser.',
            'Wire a sound into Sound to record it with the picture. Sound takes a live sound stream; without one the recording is picture only, and Recorder says so while it records.',
            'Recorder answers four things the graph can read: Recording (true while it records), Seconds, Status (what it is doing, in words) and File (the name of the last file it kept).',
            'Add a Still and wire a picture into Picture. Press Take, or send a signal into Take, and Still saves one PNG at the picture’s own size, named the same way: still-scene-2026-10-21T14-03-07.png. Its Status and File outputs say what it kept.',
            'Both need their window open: a Scene gives its Picture only while its own window draws it, and a closed Recorder window stops and keeps what it recorded. If no picture is arriving, neither makes an empty file; each says that nothing is arriving.',
            'For people who cut films of a project in a test browser: the editor and the output page answer window.__seek(seconds), which holds the clock at that moment and resolves once the frame is drawn (window.__ready is true then); window.__play() lets the clock run again.'
        ],
        tags: ['raw', 'nodes', 'record', 'recording', 'video', 'still', 'png', 'webm', 'documentation', 'show'],
        updated: '2026-10-21'
    },
    {
        id: 'laser-out-node',
        category: 'Editing',
        title: 'Laser and Laser Out — draw for the LaserCubes',
        summary: 'The Laser node draws a shape; Laser Out shows it in a small preview and sends it to the LaserCubes through this di.iiii.',
        body: [
            'Add a Laser node and pick a shape: circle, line, square, triangle, star, wave, fan or spiral; the four TouchDesigner scenes galaxy, sunflower, noisy and grid; the minimal figures arc, cross, bars, rings, corners and chevron; the sparkles — glint (one four-point star), sparkle (stars that jump to new places, one each half beat) and twinkle (stars that stay put and switch on and off each half beat); or the animations, which move by themselves on the beat — lines (five upright lines swinging in a ripple), spots (small rings that glide to new places every beat) and wobble (level lines wobbling like strings); or the scenes, a few lines, circles and dots each that move on the beat — planets (rings inside each other, a dot riding each), pendulum (lines with dots at their ends, hung from one point, swinging out into waves and back into one line every 16 beats), bounce (dots bouncing on a floor), radar (a hand sweeping a circle, dots lighting as it passes), constellation (dots joined by lines, one gliding to a new place each beat), clock (hands that tick on the beat), horizon (a sun rising over a line and setting, stars out at night) and morse (a row of dots and dashes ticking along); or the patterns, lines and circles that move on the beat — lissajous (one line turning like a ribbon, a step each beat), helix (two strands twisting like a rope), tunnel (squares stepping out into depth, a new one at the centre each beat), echo (a circle sent out from the centre every beat), sides (a triangle, a square, a pentagon and a hexagon in turn, one each beat), count (bars counting the bar: one, two, three, four), rain (short dashes falling in straight columns) and cube (a wire cube turning an eighth of a turn each beat); dust, up to 28 dots as small as the laser may draw one, half of them jumping to new places each beat; heartbeat, a heart monitor’s trace written across the picture, its spike drawn on every beat; weave, one line that splits into two, then four, then a grid of four by four and folds back, on a 16-beat loop; venn, one circle that splits into two, then three overlapping circles that mix — turning, closing in and opening on the beat — and merge back into one; point, one dot held in the middle, as small as the server lets a dot stay lit on its own (a dot alone takes all the beam’s time, so it is about twice as wide as a dust dot); or the lava shapes — lava (a lava lamp’s blobs rising and sinking, each on its own slow loop), magma (level lines flowing like a slow river, the lower ones faster), eruption (a volcano throwing bombs that climb and fall back onto the cone, one to the left on the beat and one to the right a quarter beat later), bubble (a pool whose bubbles swell for two beats and pop, throwing up a drop), crack (a crust splitting open from the middle, then branching, a new crack every 8 beats) and drip (drops hanging from a ceiling and falling into a pool, a few each beat); and volcano, the lava story in one line over four bars — a drop falls into the pool and its ripples run out, the pool swells into a volcano a step each beat, the crater bursts open and throws a bomb to each side on every beat, and the volcano melts back as the next drop falls; and strands, one line wandering along a tangle of drifting sines, the way a laser looks on a long exposure (Copies sets how tangled, 2 to 8); and crossgrid, level lines gliding down and upright ones gliding right, crossing into a grid that flows on without stopping, a new line coming in at the top and one at the left on every beat (Copies sets how many each way, 1 to 4). Copies sets how many bars, rings, stars, lines, spots, pendulums, dots, places, squares, circles, dashes, crossings, blobs, bombs or drops, and the most sides. Sparkle, twinkle, spots, morse, rain, dust and lava are small marks: below size 0.15 they become dots, and the server blanks the cube until the shape grows again. Size is 0 to 1, Rotation is in turns (0.25 is a quarter turn), and Spin turns the shape on its own, in turns per second. Colour is the beam colour, Level is its brightness from 0 to 1 — wire a Sound’s volume into Level and the shape breathes with the music. Points is how many points trace the shape.',
            'Wire the Laser’s Frame into a Laser Out node. Laser Out draws the frame in a small square preview, so you can see the shape before it goes anywhere, and sends it to the lasers whenever it changes — at most 25 times a second. Cube is “all” to drive every cube, or one cube’s name to drive just that one.',
            'The server holds the lasers DISARMED until a person arms them: press Arm (click mode, the default), or in phrase mode (the server started with DI_LASER_SIGN_OFF=phrase) type the laser safety officer\'s sign-off phrase into Laser Out and press Arm; Disarm sits above it, one click (see “Drive LaserCubes from your di”). While it is disarmed, Laser Out says so plainly — “Lasers off — disarmed on the server” — and nothing reaches the cubes, however the graph is wired. The preview still shows the shape, so you can build the whole show disarmed.',
            'Laser Out also shows how many cubes the server knows and how many are connected, and whether the server is simulating them. Blackout kills the beams the moment it rises — a Button, a Compare or a Toggle makes a good Blackout — and the frame that was queued is dropped, not sent after it. It cuts the cube’s light at once and leaves the lasers disarmed: after you lift it nothing relights until a person types the sign-off phrase and presses Arm again. The light desk’s own Blackout does not reach the lasers; use this one.',
            'The preview shades the lower half of the field red behind a dashed line: the server blanks every point below the cube’s own aim (its keep-in zone), so no beam can point lower than the cube, toward the crowd. Height lifts a shape up the field — its default, 0.5, keeps a shape of size 0.5 wholly above the line.',
            'Under the preview Laser Out lists every cube: what it is doing (armed, ready, simulated, stopped and why) and what the cube said about itself — model, firmware, points per second it plays and its maximum, its buffer, its temperature, how it is connected, its address and serial number. A cube that has never answered is not armed, even with the sign-off; a cube under the maker’s 10 °C floor is marked.',
            'Two stops work by themselves while the lasers are armed. If no frame reaches a cube for 200 ms — the editor closed, the tab hidden, the network gone — the cube is blanked and switched off; it comes back on with the next frame. If a frame holds the beam still (a dot, or one spot taking half the frame), for 200 ms, the cube is blanked too, unless the laser safety officer listed that still beam for that cube. Both numbers are still to be tested on a real cube. Laser Out keeps a held frame alive by itself; keep the editor in front during a show. A cube that is On with nothing to draw stays On, dark, until a person presses Off or Disarm all or a stop catches it (the default since 2026-10-31). In the older mode, kept (the server started with DI_LASER_DARK_OFF=auto), a cube whose frame is dark for over 5 seconds with nothing sent (or that was switched On and never got a frame) is switched off: press On. That includes a Blackout held on the Laser Out panel for more than 5 seconds.',
            'The 3D view of a room with LaserCubes draws what the laser server holds, as beams from each cube (cube 1 is the first LaserCube of the rig, and so on), so a drawing can be judged in the hall before show day. It does not yet draw a stopped cube dark.',
            'The laser server only exists on a local di.iiii (`di up`, or npm run dev). On a hosted tab Laser Out is honest and idle, and says it cannot find the laser server.'
        ],
        tags: ['raw', 'nodes', 'laser', 'lasercube', 'beam', 'show', 'device', 'performance', 'safety', 'blackout', 'sparkle', 'twinkle', 'scenes', 'pendulum', 'radar', 'clock', 'patterns', 'tunnel', 'cube', 'dust', 'heartbeat', 'point', 'weave', 'venn', 'lava', 'magma', 'eruption', 'volcano', 'bubble', 'crack', 'drip', 'strands', 'crossgrid'],
        updated: '2026-11-07'
    },
    {
        id: 'laser-desk',
        category: 'Spaces & access',
        title: 'The laser desk',
        summary: 'A desk for the LaserCubes, like the lighting desk: a bank of looks, the live look to edit, a master and a BPM clock, at /laser on a di.iiii running on your own machine.',
        body: [
            'A di.iiii running on your own machine has a laser desk at /laser, beside the lighting desk at /light. It plays the LaserCubes the way the lighting desk plays lamps: press a look and it is on the cubes; edit it and the cubes follow at once; Store keeps the change in its tile. The server draws the cubes’ frames, so the lasers keep going when the browser tab sleeps or closes.',
            'Control has three parts. Looks is the bank: a tile per look, playing it as the cubes would on the desk’s beat. A tile works like a clip in Resolume: click its picture to put the look on the cubes (keys 1 to 9 do that for the first nine), click its name to open it in Edit; drag a tile to move it. Stage shows what each cube holds right now, after its keep-in zone, which is shaded. Edit shows the look on a Preview and changes the look itself: every look keeps its own changes, and when it is the one on the cubes they show each change at once. Copy makes a new tile from it; Delete takes two clicks. A dot after a name marks a look changed or new since the last Save. Save (top bar, or Ctrl+S) keeps each changed look as a NEW scene at the end of the bank (“Star 2”, or the name you gave it), and the saved look goes back to how it was, so Save never overwrites a look; a new name alone renames it in place, and a look on the cubes plays on as its new scene. Save is lit while there is something to save; a clean stop of di saves the same way. Edit sets its shape (the Laser node’s shapes: the four TouchDesigner scenes galaxy, sunflower, noisy and grid, the minimal figures arc, cross, bars, rings, corners and chevron, the sparkles glint, sparkle and twinkle, whose stars change on the desk’s half beats, and the animations lines, spots and wobble, which move on the desk’s beat; tick Cycle to pick several and they play in turn), its colour or Rainbow, its size, height, place across, rotation, copies, points and level, and how it moves on the beat — Spin in turns a beat, Pulse (the size breathes), Sweep (the picture swings across), Chase (each cube runs that many beats behind the one before) and Mirror (every second cube mirrored); Speed sets how fast the shape moves by itself against the beat (2 is twice as fast; a strand also grows longer). Beam: Split draws the picture again in the split colour, a little apart, as a laser whose colours are misaligned, and where the two meet the light adds — red and green make yellow; a picture too busy to draw twice in one pass of the cube stays one beam. Flicker dips the brightness at random, every frame, by up to half. Cubes picks which cubes the look draws on; the others are held dark.',
            'Colour has seventeen colours a laser draws well — red, orange, amber, yellow, lime, green, mint, cyan, sky, blue, indigo, violet, purple, magenta, pink, white and warm white (their names show on hover) — and the picker for any other. Under them, My colours keeps your own: + opens a palette — twelve hues from pale to deep, then whites and greys, with a picker and a #hex field for any other — and the colour you choose is kept there; × takes one out; the desk keeps them with the bank, for every page and the next show.',
            'Motion (a calm | full choice in the Looks header, kept in this browser): calm is the default and is easy on a computer that also runs the show. Only the look on the cubes, the look open in Edit and the tile under the pointer move; every other tile holds a still picture, redrawn when its look, its size or the beat changes. The Preview draws at most about 30 pictures a second and nothing while the page is hidden, and the Stage is asked for the cubes’ pictures every half second unless a cube is on or a look is open in Edit, then 12 times a second, and a cube’s picture is drawn again only when it changed. Full keeps the older motion: every tile on screen plays at up to 20 pictures a second and the Stage is asked 12 times a second.',
            'Keys (the ? button lists them): 1 to 9 or Enter send a look to the cubes (Enter: the one open in Edit); the arrows open the look beside, above or below; Ctrl+C and Ctrl+V copy the look in Edit and paste it as a new look after the one in Edit, also into the desk in another tab; Ctrl+D duplicates it; Delete deletes it; Ctrl+Z undoes and Ctrl+Y (or Ctrl+Shift+Z) redoes any change to the bank — an edit (a slider dragged is one step), a copy, a paste, a delete, a new name, the order, a Save’s new scenes — and the look on the cubes follows an undo; Ctrl+S saves; F2 renames; Esc leaves the name field, then closes Edit; B blacks out on every page, even with a slider or a checkbox in focus (a second B stays dark and one inside 0.4 s is ignored; Shift+B lifts the blackout), T taps the beat. The number keys, Enter, Delete, Backspace, the arrows and F2 work on the Control page only, and a key held down does not repeat. While you type in a name the keys are the field’s own. ↶ and ↷ beside Save undo and redo too.',
            'The top bar is on every page and on a phone it comes first: BPM and Tap (T), Master, Blackout (B: every cube dark, the look kept, and the laser server blacked out too, even when the desk is released or another Out drives a cube; the button only turns it on, so a double-click never relights; Release or Shift+B lifts it; Blackout also switches every cube off, so On and the sign-off phrase bring them back — tick "Blackout keeps the arm" for the older blackout that stays armed: every cube and every Out still goes dark and stays dark until you lift it, but the cubes are not switched off), Release (the desk lets go of the cubes and switches them off so a Laser Out or the show can take them; it lifts the blackout) and Disarm all. A cube stopped for a still beam or a too-long frame reads "stopped — press Go": a Go on a look lights it again on its next new picture that passes the guards.',
            'Setup lists the cubes: their place left to right (Mirror and Chase follow it), their address and whether they answer, their output (On arms one cube; the first On of a run asks for the laser safety officer’s sign-off phrase), whether the desk drives them, and each cube’s own mirror, size and offset. Size, Across and Up show their number, change when you let go of the slider, and never by the mouse wheel or a trackpad scroll (a value outside the slider’s range is refused, not pulled to the end); the table is not redrawn while your hand is on it. A cube’s card on the Control page says “N % of this look is off the field” when part of the picture is cut off, and Setup says “dark” for a cube that is fed a picture with nothing lit. Find cubes asks this computer’s networks which LaserCubes are there, and Use these writes them into the laser settings; nothing lights while you look. A cube that is On with nothing to draw stays On, dark, until you press Off or Disarm all, and its card says “On, nothing to draw. Pick a look.” (the default since 2026-10-31). In the older mode, kept (the server started with DI_LASER_DARK_OFF=auto), it switches itself off after 5 s (a safety rule: a cube is never left armed with its output on for whoever sends next): the head of Looks and the cube’s card count the seconds down, and once it has switched off they say why until its next On. Pick a look first, then On.',
            'Follow light scenes (in the top bar, off until you tick it, saved with the desk) joins the two desks: pick a scene on the lighting desk at /light and the look that follows it goes live here, so one scene drives both. In Edit, Follows light scene says which light scene puts the open look live: one scene, one look, and none keeps a look out of it. The first time, looks are matched by their first word and number (a look named Act 05 Storm follows the scene Act 05 Storm); a choice made in Edit always wins. The link only changes which look is live: it never arms a cube, never lifts a Blackout and never changes Master or BPM, and after Release nothing reaches a cube until a person presses On. It follows a scene picked on di’s own page on this computer, or by a tool that carries the lasers’ local token; a scene fired from anywhere else changes the lights only. The lighting desk shows each scene’s laser look in small type.',
            'Scenes (a row at the top of Looks, 2026-10-31): one button for each scene on the lighting desk, in the lighting desk’s own order, with the laser look that follows the scene small under its name (“lights only” when none follows it). One press recalls the scene on the lighting desk and puts that look on the cubes, from this page, whatever the Follow light scenes switch says; a press with no look is lights only. The scene the lighting desk has on has a bright border and a bold name, and the row says which one in words; the look on the cubes says LIVE. A press never arms a cube, never lifts a Blackout and never changes Master or BPM. If the lighting desk refuses or does not answer, the row says so in plain words (the look is still put on the cubes) and tries nothing again. The row asks the lighting desk once a second, and not while the page is hidden.',
            'A link can propose removals (2026-10-31): open the desk as /laser?remove=ring,star (look ids, comma-separated, at most 200) and the top of Looks asks “Remove these 2 looks from the bank?” with each look’s name. A person taps Remove or Keep them, and nothing is removed before that tap. The look on the cubes is never removed (it says “kept: it is on the laser”) and an id that is not in the bank says “not found”. Remove deletes the looks one at a time as Delete does, then Saves; Undo in the answer brings them back and Saves again. This is how a script or an agent asks for a removal: the laser routes answer only this page, so the person at the desk always decides.',
            'A link can propose a look set (2026-10-31): open the desk as /laser?set=my-set (a set file shipped with the page in laser/ui/sets/) and the top of Looks asks “Apply the look set my-set?” with each look now → new and the new look’s picture; nothing changes before a person taps Apply, the looks keep their ids and scene links (written in place, not as Save, which would add new scenes), a look the bank lacks is made new, and Undo puts them all back.',
            'Layout (2026-10-31): the desk has two layouts, Grid and Classic, switched by the two buttons in the top bar and kept in this browser (or by a link, /laser?layout=classic or /laser?layout=grid), and Grid, the default, makes Looks the biggest part of the page (nine columns, the keys 1–9 printed on the first nine looks, a grid that slides inside its own pane while nothing else moves) with Master, BPM, Tap, the follow switches and the Stage (one small line, a 96 px picture of each cube) in a rail at the right, every edit group in a strip along the bottom and the stops (Blackout, Release, Disarm all) alone at the right end of the top row, while Classic is the desk as it was, kept whole, and is what a window smaller than 1240 × 640 shows.',
            'Layers, at the top of Edit: 1 is the look itself, + adds a copy of the open pattern with every setting (up to three), × removes the open one. Change a copy’s height, shape or anything else. A laser draws one layer, never two at once, so a copy never doubles a laser’s signal: under the layer buttons, pick the lasers the open layer plays on (the same chips as Cubes). Picking a laser for one layer takes it from the others, and a laser another layer draws shows that layer’s number. A new copy is on no laser, so it shows only in the Preview until you pick its lasers. The Preview and the tile show every layer together.',
            'Mapping, in Setup, pins a cube’s whole picture to the wall or screen it lights, as Resolume’s corner pin: drag its four corners; click one and the arrow keys move it a little (Shift: more; 1 to 4 choose a corner). Test picture puts a white square with its cross and diagonals on that cube through the map, so each corner can be laid where it belongs; it goes off when you leave Setup. Upside down flips a cube that hangs the other way up, and Reset gives the whole field back. Every look is drawn inside the map. Corners that cross or line up are not used: the cube keeps its whole field.',
            'The music: Audio listens through this computer’s microphone or a sound card (Setup → Audio picks the input; the browser asks once). After about eight seconds it shows the tempo it hears, and locked once it holds. Auto then makes the desk’s BPM and beat follow the music, the beat count running on so a long scene does not restart; Resync puts beat one now. A look’s Audio slider makes its size ride on the music: quiet draws it smaller, the bass swells it and every kick punches it to full; when the desk hears nothing it is drawn at its own size. If the laser lags the sound, raise Laser ahead in Setup → Audio (it starts at 40 ms). Only a page with Audio on listens, and it has to stay open.',
            'LFO: the ~ beside a slider in Edit (Size, Height, Across, Rotation, Level, Pulse, Sweep, Displace, Wobble, Split, Distance, Flicker) makes that slider move by itself on the desk’s beat, as Resolume’s BPM sync. Pick its wave (Sine, Tri, Saw, Square, Random), Every (the beats it takes to go once round) and Depth; a thin mark on the slider shows where it is now. An amount’s slider is the top and Depth how far down it goes; Height, Across and Rotation swing round where they are set (Saw at 100 % on Rotation turns the picture round once a round). Size never goes under 0.15 by an LFO, where a picture would be a still beam. Every look and every layer keeps its own LFOs, Chase delays them from cube to cube, ~ again switches one off and keeps its settings, and Reset clears them.',
            'Send to, the row above the tiles (All, 1, 2, 3, 4), picks which lasers the next tile you press plays on: pick 2 and 3, press a picture, and only lasers 2 and 3 change while the others keep what they draw. All puts it back on every laser. A laser the look no longer plays on goes dark rather than freezing on its last picture. Setup → Window shows the window grid of a projection the lasers are mapped on, when that projection’s engine runs on this computer; drag its corners to line it up with the real window, and Test draws the grid on the lasers. With no engine running, the panel says so and changes nothing.',
            'Unfold, in the bank and among the Laser node’s shapes, is one line on a 16-beat loop: a circle that pulses on every beat, winds into a spiral, runs out from its eye into the line round the whole picture, holds that square and draws back into the circle.',
            'Clock and audio in the top bar (the operator’s desk):  The clock and the music: BPM and Tap (T), Audio with its level and a square that lights on every kick, Auto, Resync (R) and the tempo it hears. Then Master, Blackout (B: every cube dark, the look kept), Release (the desk lets go of the cubes so a Laser Out or the show can take them) and Disarm all, which stay together however narrow the window.',
            'The desk’s 20-per-second tick catches and logs its own errors (once per different error) and keeps running. The desk is one more sender to the laser server, next to Laser Out and the show player, and every rule of the server applies to it: the cubes start disarmed at every start, the keep-in zone blanks what would point below the cube, the galvo and still-beam guards and the signal-loss stop work as for any frame, and one sender drives a cube at a time — a cube a Laser Out holds refuses the desk, and Setup and Stage say so. A start finds the desk released: the bank, the clock and the setup are kept, nothing is on the cubes until a look is pressed.'
        ],
        tags: ['laser', 'lasercube', 'desk', 'looks', 'bpm', 'show', 'live', 'safety', 'blackout', 'performance', 'light', 'scenes', 'mapping', 'corner pin', 'audio', 'auto bpm', 'unfold', 'layers', 'copy', 'lfo'],
        updated: '2026-10-31'
    },
    {
        id: 'show-desk',
        category: 'Spaces & access',
        title: 'The show desk',
        summary: 'One screen for the person who runs a show: the lighting desk’s scenes and lamps and the laser desk’s cubes side by side, with one Blackout for both, at /serverXR/show/ on a di.iiii running on your own machine.',
        body: [
            'A di.iiii running on your own machine has a show desk at /serverXR/show/, beside the lighting desk (/light) and the laser desk (/laser). It is made for the night itself: one screen, no scrolling, big buttons you can find in a dark room. It keeps nothing of its own. Everything you press on it is the lighting desk’s or the laser desk’s own control, so each desk’s rules apply as they do on its own page, and the full desks are one click away in the row at the bottom (Laser desk, Light desk).',
            'The top line says what is on: the scene on the lights, the look on the laser, and Laser On or Laser Off in big letters. At its right end, always in the same place, is Blackout all: one press puts the lights and the laser dark (each desk’s own Blackout), and it only ever goes dark, so pressing it again, however many times, keeps them dark. B does the same from the keyboard (not while you type in a text field). Lifting is separate and per desk: Lift lights, under Blackout all, lifts the lights, Lift laser beside it lifts the laser, each only when its desk answered and is dark, and Shift+B lifts each desk that is dark. A lift is offered only for a desk that answered its last read and says its blackout is on; a desk that did not answer is never lifted from here. A second lift of the same desk within 600 ms is ignored, so a double-click lifts once. When the laser desk’s Blackout switches the cubes off, lifting it leaves them Off until you press On.',
            'Scenes are the lighting desk’s scenes, in its order. Each button shows the scene’s name, the laser look that follows it (set on the laser desk: Follows light scene) and small squares in the colours of the lamps in that scene. A press recalls the scene on the lights and puts its look on the laser: the same two steps as the Scenes row on the laser desk. The scene on the lights is marked; LIVE marks the scene whose look is on the laser. The line under the top bar says what the press did, or why a desk refused it.',
            'The live strip, under the scenes, plays the look that is live on the laser with your fingers: colour pads, shape pads (spots, the dots, come first, so any look becomes dots with one tap), effect pads for Pulse, Sweep, Spin and Cycle (a tap turns the effect off, a tap again brings it back at its last depth; its depth fader sits beside it), Mirror and Rainbow, faders for the rest of the look (level, size, copies, rotation, phase, the beats of pulse and sweep, points), the laser desk’s BPM and Tap, and an XY pad at the right where your finger places the look (x across, height up). Each move is the laser desk’s own look edit for the live look, at most every 60 ms. With no look live the strip says “No look is live: press a scene” and sends nothing.',
            'Save scene writes the lamps as they are now into the lit light scene (the lighting desk’s Update) and the live look as it plays now into its own look on the laser desk, keeping its name and the scene it follows. Undo is the laser desk’s Undo (one step) and recalls the lit light scene as it was written. Beside the status, “unsaved changes” shows while the laser desk has changes not yet written; the lamps are written by Save scene.',
            'The fader bank across the bottom: every lamp the lighting desk has patched is one row, with its colour, its name, a lying fader, its level and its colours (sent as that lamp’s own colour channels); the lighting desk’s Master with Release holds and the laser desk’s Master lie down too, at the right of the rows; and under them every cube has its Size (also lying), a picture of what it draws now, and big On and Off buttons. Upright, a switch in the bottom line kept in this browser, brings back the console posture, a tall strip for every lamp. On is always your press, one cube at a time; nothing on this page sends On by itself, and a guard’s stop is shown here and lifted only on the laser desk.',
            'MIDI: plug in a controller and the line at the bottom names it (or says none seen). The default map is the Allen & Heath Xone:K2’s, from its maker’s guide: faders 1 to 3 the first three lamps and fader 4 the Lights master; the pots the live look (level, size, height, copies; spin, pulse, sweep and the Laser master; the first cube’s size); the four top knobs rotation, x, cycle and phase; buttons A to J the scenes 00 to 09 and button P Blackout all (dark only). A fader or a pot moves nothing until it passes the value on the screen, so nothing jumps. Learn: tap Learn, tap a fader, a scene key or Blackout all, then move one control; the map is kept in this browser and Export map shows it as text. On, Off, the lifts, Undo and Save are never on MIDI. The lighting desk has its own MIDI page as well.',
            'With no lamps patched, no cubes set up, or a desk that does not answer, that half says so in plain words and the other half works on. The page reads each desk once a second and stops reading while it is hidden.'
        ],
        tags: ['show', 'desk', 'light', 'laser', 'lasercube', 'scenes', 'blackout', 'live', 'performance', 'safety'],
        updated: '2026-10-31'
    },
    {
        id: 'lamp-node',
        category: 'Editing',
        title: 'Lamp — one stage lamp in the Nodes scene',
        summary: 'The Lamp node is one stage lamp: pick its type and mode from the fixture library, give it a universe and an address, and it answers the DMX the lighting desk would send for it, standing in the scene with its beam.',
        body: [
            'Add a Lamp node. Type is a lamp type from the fixture library, by its id (up-b380f, up-pl5403 and the rest of the library); Mode is one of that type’s modes — leave it empty for the type’s own default. Universe and Address say where the lamp sits on the rig, counted from 1 as every crew counts.',
            'Dimmer, Pan, Tilt, Strobe and Zoom take 0 to 1, the way every wire in Nodes does; Colour takes a colour. Pan and Tilt rest at 0.5, the lamp’s home. A lamp whose chart has a fine channel for pan, tilt or dimmer gets 16-bit movement. Strobe and Zoom send the chart’s own byte (what 0 and 1 mean is the lamp’s chart), and left unwired they leave their channel where the chart rests it — so a shutter that is closed at 0 stays open.',
            'Colour reaches a lamp with red, green and blue channels. A lamp with a colour wheel is not driven by Colour, and its beam in the scene stays white rather than show a colour the lamp would never make.',
            'DMX answers the lamp’s bytes with its universe and address. They are the bytes this di.iiii’s lighting desk sends for the same lamp told the same thing — a test patches every mode of the library on the desk and compares them byte for byte. Patch answers where the lamp sits (for example “UP-PL5403 8ch · U2.010-017”), or why it sends nothing: no type, a type the library does not have, or a lamp whose channels would run past 512.',
            'In the scene the Lamp stands with a body of its type’s published size, turned by Pan and Tilt over the type’s own range, and a beam of the type’s published angle that stops at the first solid shape it meets (a Cube, a Plane, a Model and the other solid shapes). A Lamp with no type draws a 25° beam that Zoom opens from 10° to 50°, and sends nothing.',
            'Not yet: DMX Out does not take a Lamp’s DMX wire, so a Lamp’s bytes do not leave the graph on their own; the body is a plain box, not the type’s model; Strobe does not flash the beam in the scene.'
        ],
        tags: ['raw', 'nodes', 'lamp', 'fixture', 'dmx', 'patch', 'beam', 'stage', 'light', 'moving head'],
        updated: '2026-10-21'
    },
    {
        id: 'drive-lasercubes',
        category: 'Editing',
        title: 'Drive LaserCubes from your di',
        summary: 'Cable the cubes and your computer together, find the cubes from Laser Out, arm, play, disarm — no terminal and no files to edit.',
        body: [
            'This works on the di installed on your own computer (Windows, macOS or Linux), opened in a browser on that same computer at http://diiii.localhost/. Arming, sending frames, choosing cubes and the stops (Disarm, Blackout) answer only to that browser, and only to di\'s own page in it: a phone, another laptop, a link through a proxy or another website open in the same browser can watch, but cannot arm or drive the cubes.',
            'CABLE. Plug every cube and your computer into one network switch or router with Ethernet cables. Set each cube to Client mode, so it joins that network instead of making its own. Something on the network has to hand out addresses: a router does. With a plain switch and no router, your computer gets an address starting 169.254 and Find cubes says so; on Windows, turning on Internet Connection Sharing for the Ethernet adapter makes the computer hand out the addresses itself.',
            'FIND CUBES. Add a Laser Out node and press Find cubes. di asks every address of your computer\'s private networks (addresses starting 10., 172.16–31. or 192.168.; a VPN like Tailscale and public addresses are skipped and listed) the cube\'s read-only question — what are you? — and lists the cubes that answered: model, address, serial, firmware, temperature. Nothing is lit by asking. Tick the cubes you want, give each a name, and press Use these. The cubes are kept by their serial number, so a cube that comes back tomorrow on a new address keeps its name and its place in your graph. The still beams your laser safety officer approved stay with that serial too: a different cube that now has an old cube\'s address never gets them. Using new cubes always disarms first.',
            'If the search says your computer refused to send, a firewall is blocking di: on Windows, open Windows Security, then Firewall, then Allow an app through the firewall, and allow Node.js or di on Private networks. If no cube answers, check the cube is on, in Client mode and on the same switch, then search again (one search at a time, a few seconds apart).',
            'ARM. Pressing Arm is a person saying the room is safe (click mode, the default). In phrase mode (DI_LASER_SIGN_OFF=phrase, the older way, kept) the laser safety officer for this run types the sign-off phrase into the field first; the phrase is not shown anywhere in di, and the field starts empty every time. A cube that never answered is not armed.',
            'DISARM. The red Disarm button is always at the top of Laser Out: one click switches every cube\'s output off. Blackout clears the frames; Disarm stops the cubes.',
            'ONE LASER OUT PER CUBE (the TouchDesigner way). Each Laser Out has a Cube IP field, always there and always editable. Find cubes fills it: press Use for this Out next to the cube you want, and the Out keeps that cube\'s address and serial. You can also type the address by hand. Only addresses on a private network are taken (10., 172.16–31., 192.168.). di asks that address the cube\'s read-only question, and under the field the Out shows what it found: answering (with the cube\'s model and serial), wrong serial (a different box has that address now), or no answer. Two lasers means two Laser Outs, each with its own address. A cube belongs to one Out at a time: a second Out given the same cube\'s address is refused, and the message says why.',
            'ON / OFF ON THE CARD. A Laser Out with an IP has its own ON/OFF button, and it switches only that Out\'s cube. The first ON of a run asks for the sign-off phrase. A run starts when di starts, and again after Disarm all. After that, each Out\'s ON is one click. OFF is always one click. Disarm all, under the button, switches every cube off and ends the run, so the next ON asks for the phrase again.',
            'THE REAL STOP is the key switch on each cube (and the interlock or E-stop, where you have one). Disarm is software and needs the computer and the cable to be working; the key switch does not. Keep a hand near it for the whole run.'
        ],
        tags: ['laser', 'lasercube', 'arm', 'disarm', 'find cubes', 'network', 'windows', 'safety', 'device', 'performance', 'show'],
        updated: '2026-10-14'
    },
    {
        id: 'laser-trace-node',
        category: 'Editing',
        title: 'Laser Trace and Laser Merge — draw any shape with the LaserCubes',
        summary: 'Laser Trace turns a shape from the scene nodes into lines the lasers draw; Laser Merge joins two drawings; Laser Out sets how many points a frame uses.',
        body: [
            'Wire any shape into a Laser Trace — a Cube, a Sphere, a Geo, a Merge, an Array — and its Frame into Laser Out. What the 3D view shows is what the laser draws: the same sizes, positions and turns, and each piece keeps its own colour (a red cube and a blue sphere draw red and blue). Wire a Colour into the Trace to draw everything in one colour; Level dims it from 0 to 1.',
            'Draw picks how a shape becomes lines. Outline, the default, draws few clean lines: a box’s 12 edges, a sphere’s outline ring, a cylinder’s two rims and its two sides. Edges draws every crease sharper than Angle (30° unless you change it). Wireframe draws every edge of the mesh, like a TouchDesigner wireframe — many lines, so each is drawn less often. Points draws every corner of the mesh as a dot; the server stops any beam that stays still too long.',
            'View Front looks straight down the scene’s depth, with Size in field units per metre (0 fits the shape into most of the field). View From a point puts the laser at Position, aiming at Aim, and draws what it would see by angle, the way the cube’s mirrors move. A line that leaves the field is cut at the edge, never squashed along it.',
            'Laser Merge joins two drawings, from Laser Traces or Laser nodes; chain Merges for more. Laser Out puts the drawing in order (nearest line next) and spaces its points evenly along the lines. Points sets how many points a frame uses (1000 unless changed); Auto sizes it from the length of the lines. Fewer points draw the frame more often; more points give more detail and may flicker. Budget is a plain port too, so an Oscillator or a MIDI fader can drive it. It is never more than the cube can draw in 67 ms, and the line under the slider shows the number in use, the paths, and the time the trace took. Each cube line says how often the cube scans the drawing.',
            'Animate as in TouchDesigner: wire an Oscillator into a Geo’s Rotation and the Laser Trace follows it. The flicker and the speed of the lines are still to be judged on the real cubes.'
        ],
        tags: ['raw', 'nodes', 'laser', 'lasercube', 'trace', 'outline', 'wireframe', 'points', 'merge', 'budget', 'geometry', 'touchdesigner'],
        updated: '2026-10-14'
    },
    {
        id: 'slider-pad-nodes',
        category: 'Editing',
        title: 'Slider and Pad — a fader and a stick for the thumb',
        summary: 'Slider is a fader (Value between Min and Max); Pad is a two-axis stick (X and Y from -1 to 1). Both open as windows sized for a thumb, in the editor and in Perform.',
        body: [
            'Slider and Pad sit next to Button in the bring in family. Each opens as a window you drag in with a finger or a mouse, on a desk or on a phone, and in Perform as well as in the editor.',
            'They work like Button. While your finger is down, the window you are touching follows it: Value (or X and Y) moves with the finger and Held is true. When you let go, the level is written into the project, and every other window and every node downstream agrees on it. The other windows see the new level when you let go, not while you drag.',
            'Slider: Min and Max set the range (0 to 1 unless changed), and Direction picks Vertical (top is Max) or Horizontal (right is Max). With the slider focused, the arrow keys move it by a hundredth of the range.',
            'Pad: X runs left to right and Y bottom to top, both from -1 to 1, with 0, 0 in the centre. With Spring back on (the default) it is a stick: letting go returns it to the centre. Off, the pad keeps the point where you let go.'
        ],
        tags: ['raw', 'nodes', 'slider', 'fader', 'pad', 'joystick', 'touch', 'phone', 'perform', 'held'],
        updated: '2026-10-21'
    },
    {
        id: 'beat-and-oscillator',
        category: 'Editing',
        title: 'Beat and Oscillator — move things on the beat',
        summary: 'Beat is a clock: a tempo and a beat 0. One master clock runs for the whole project; Oscillators follow it, or an extra clock you wire in. The Light desk can lend a Beat its tempo and tap.',
        body: [
            'One master clock always runs in a project: 120 BPM until you add a Beat. The first Beat whose Clock is set to Master is the master; every other Beat is an extra clock. Each Beat gives Ramp (0 to 1 over its Period, in beats), Pulse (on for the first tenth of each period), Count, Beat (1 to 4 in the bar), Bar, Ramp bar and BPM, and its Clock output for Oscillators.',
            'An Oscillator still runs in Hz, as before, until you give it Beats: then one cycle lasts that many beats (¼ to 64) of the master clock, or of the Beat you wire into its Clock. Wave picks the shape of the Out output — Sine, Triangle, Ramp, Square, Pulse, Random glide, Sample & hold; Amplitude and Offset scale and move it; Bias leans it (on a square it is how long it stays up); Reset starts the cycle again now. The old Sine, Square, Triangle and Saw outputs are unchanged, so a project made before this moves exactly as it did.',
            'Tap and Reset on a Beat: wire a Button or a Keyboard key in. Two taps set the tempo and put beat 0 on the last tap; every window keeps the same beat. Clock and Tempo from are settings in the Beat’s inspector, not inputs: nothing wired in can change them. Set Tempo from to Light desk and the Beat takes the /light desk’s tempo and phase instead, and a tap goes to the desk; when no desk answers, the Beat keeps its own tempo and its Status says so.',
            'The waves are the light desk’s own: a Sample & hold on an Oscillator and a random LFO on the desk draw the same values at the same moment. Still to be seen on the real cubes: a Laser Trace pulsing on the beat, and a tap on the desk moving the laser’s tempo.'
        ],
        tags: ['raw', 'nodes', 'beat', 'clock', 'master clock', 'bpm', 'tempo', 'tap', 'oscillator', 'lfo', 'wave', 'laser', 'light', 'touchdesigner'],
        updated: '2026-10-21'
    },
    {
        id: 'beat-grid-node',
        category: 'Editing',
        title: 'Beat Grid — music to wires',
        summary: 'Beat Grid reads a baked analysis of a track (its beat times and three bands) at a time in the track, so things move on the music and the piece can still be seeked.',
        body: [
            'Paste a baked beat analysis into Beat Grid\u2019s Analysis (JSON: a list of beat times in seconds, and optional Low, Mid and High bands), or wire a Text holding it. Leave Time unwired and it reads the project\u2019s clock in seconds; wire a number in to read any other second of the track.',
            'It gives Beat (1 to 4 in the bar), Phase (0 to 1 toward the next beat), Age (seconds since the last beat), Bar, Count, Pulse (the first tenth of each beat), Strong (Pulse, on a strong beat only: the bar downbeats unless the analysis lists its own), Low, Mid and High, BPM (from the gap around now) and a Clock: wire it into an Oscillator with Beats set and the Oscillator moves in time with the music, even where the tempo drifts.',
            'The same second always gives the same numbers, which is why it reads a baked analysis rather than listening live. For live levels use Sound or Microphone. The bake method is written down but not built or measured yet; until it is, an analysis has to come from elsewhere.'
        ],
        tags: ['raw', 'nodes', 'beat', 'grid', 'music', 'bands', 'bass', 'bar', 'tempo', 'clock', 'oscillator', 'seek'],
        updated: '2026-10-21'
    },
    {
        id: 'laser-file-text-nodes',
        category: 'Editing',
        title: 'Laser File and Laser Text — draw a file or a word with the LaserCubes',
        summary: 'Laser File draws an ILDA show file or an SVG drawing; Laser Text writes a word in a single-stroke font. Both wire into Laser Out like Laser Trace.',
        body: [
            'Laser File takes a file from the project: an ILDA file (.ild — formats 0, 1, 4 and 5, the ones laser shows are traded in) or an SVG drawing. It reads the file itself to tell which it is. An ILDA file draws as its author made it, in its own colours and order; Frame picks which frame, and Speed above 0 plays the frames that many a second. An SVG is fitted into most of the field, every path in its stroke colour (green where it has none); its curves and arcs become short straight lines no farther than Tolerance from the true curve. Only <path> shapes are read: rectangles, circles, text and transforms in the file are counted on Status, not drawn.',
            'Laser Text writes Text in the Hershey Roman Simplex font, one stroke per line of each letter, the way engraving machines and plotters write. Size is a capital letter\'s height; Height is where the text sits up the field (0.5 keeps it above the half the cube blanks). Letters outside plain ASCII draw as ?, and text too big for the field is made smaller to fit — Status says so.',
            'Both send at most 2000 points, the most a frame carries; a bigger file is thinned evenly and Status says how many points were cut. A file that is not an ILDA or SVG, or is cut short, is refused and Status names why. Size and Height can carry a drawing past the edge of the field: what goes past is left dark, never pressed flat against the edge, and Status counts the points that were. Neither node has been seen on the real cubes yet.',
            'The Hershey fonts were originally created by Dr. A. V. Hershey while working at the U. S. National Bureau of Standards. The format of the font data was originally created by James Hurt, Cognition, Inc.'
        ],
        tags: ['raw', 'nodes', 'laser', 'lasercube', 'ilda', 'svg', 'file', 'text', 'hershey', 'font', 'import'],
        updated: '2026-10-21'
    },
    {
        id: 'visitor-and-tilt-nodes',
        category: 'Editing',
        title: 'Visitor and Tilt — what the phone or screen is, as wires',
        summary: 'Visitor tells the graph whether the screen is a phone, asks for reduced motion, stands in portrait, how wide and tall it is, its language and whether it is embedded; it also keeps a Name, Hue and Id in this browser. Tilt turns how the phone is tipped into X and Y from -1 to 1.',
        body: [
            'Visitor has no window. Its outputs are Phone (a touch screen whose short side is under 600 pixels, so a tablet is not a phone), Reduced motion (the person asked their device for less movement), Portrait (taller than wide), Width and Height in pixels, Language (the first part of the browser language, such as en or hy) and Embedded (the page is in a frame, or its address has embed=1 or preview=1). They change as the screen turns or resizes. Wire Phone into a Route to draw fewer things on a phone, or Reduced motion into a Mix to slow an Oscillator down.',
            'Name, Hue and Id belong to the person, not the project: they are kept in this browser, so two people see their own. Id and Hue (0 to 1, the Hue of a Colour Split) are made on the first visit. Wire a text into New name and it is kept; an empty New name keeps the old one. Where the browser refuses to keep anything, they last until the page is closed.',
            'Tilt gives X (the right edge dipping is plus) and Y (the top edge dipping is plus), from -1 to 1. Level is however the phone was held at the first reading, and Range is how many degrees reach 1 (30 unless changed). Live says a reading has arrived. On an iPhone the browser asks first, and only after a tap: Tilt asks at the first tap anywhere on the page, and stays at 0 and not Live if the answer is no. On a computer it stays at 0.',
            'Both work where the Nodes editor runs, on the desk and in Perform. The published page and /out do not run them yet: there they answer their plain values (not a phone, 0 wide, level).'
        ],
        tags: ['raw', 'nodes', 'visitor', 'phone', 'mobile', 'reduced motion', 'portrait', 'language', 'embed', 'tilt', 'orientation', 'gyro'],
        updated: '2026-10-21'
    },
    {
        id: 'cue-node',
        category: 'Editing',
        title: 'Cue — the cue list on a wire',
        summary: 'The Cue node reads the project\'s cue list: which cue is on, its name and look, how far into its fade and hold it is. Go, Back and Jump move it.',
        body: [
            'A project\'s cue list is the one the Projection desk, the Perform window\'s Cues and the cards page edit: each cue has a name, a fade, a hold and, if it lights the rig, a look. The Cue node puts that list on wires. Index is the cue that is on, counted from 0 (-1 before the first cue). Name and Look are its name and its look. Progress runs from 0 to 1 over the cue\'s hold, or over its fade when the fade is longer. Fading is on while the fade runs. Fired changes each time a cue fires.',
            'The timing is the desk\'s: a cue fades in from the moment it fires, its hold counts from the same moment, and when the hold is served the next cue fires. A hold of 0 waits for Go. Loop takes the list from its last cue back to the first; unwired, it follows the cue list\'s own loop switch.',
            'When the project has a show started on the show clock, the node reads the cue every room is on. Wire a Button\'s Presses, a Keyboard or Time\'s Beat into Go to move to the next cue, the same into Back for the one before, and a number into Jump to fire that cue. A cue you move to this way is fired as the Perform window fires it: its surfaces change and its look is called up on the Light desk when one is running here.',
            'Presses are counted in the window you press them in. A window opened later starts from the cue list as it finds it. Two editors open on one project both fire the cue a press moves to.'
        ],
        tags: ['raw', 'nodes', 'cue', 'cue list', 'show', 'go', 'fade', 'hold', 'look', 'perform'],
        updated: '2026-10-21'
    },
    {
        id: 'qr-code-node',
        category: 'Editing',
        title: 'QR Code — a live code phones can scan',
        summary: 'QR Code draws an address as a code people scan with a phone. Left empty, it shows this tier\u2019s own address, so it never goes stale.',
        body: [
            'Add a QR Code and wire its Picture into a Plane\u2019s Texture, an Image panel or Picture Out. Phones in the room scan it and open the address it holds.',
            'Text is the address. Left empty, it is this tier\u2019s own address, read again every time the graph runs: move the project to another tier and the code changes with it, instead of pointing at a host that is gone. Type an address into Text, or wire in a String, to send phones to one page.',
            'Correction says how much of the code can be covered or worn and still read: L about 7 %, M 15 % (the default), Q 25 %, H 30 %. A higher level makes a denser code for the same address, so keep M for a screen and use H for a print that people will lean on.',
            'The code is redrawn only when the address or the level changes. An address longer than a QR code can hold (about 2,900 characters at L, 1,270 at H) draws nothing rather than a broken picture.'
        ],
        tags: ['raw', 'nodes', 'qr', 'qrcode', 'scan', 'phone', 'address', 'link', 'picture', 'texture'],
        updated: '2026-10-21'
    },
    {
        id: 'build-zones',
        category: 'Editing',
        title: 'A room that arranges itself',
        summary: 'Turn build zones on and the room stops being free space: everything hung lands on the wall, in line, whoever adds it and however.',
        body: [
            'A room open to everybody fills up with everybody\'s aim. The Open Jam room came out of one night with thirty phones in it: photos at the origin, photos behind the wall, cones and empty text boxes left where someone found the editor. Nothing was wrong with any single edit. The room was simply free space, and free space is what a crowd makes a mess of.',
            'Build zones make the wall a set of numbered slots. A photo that arrives is put in the next free one, scaled to the row height and squared to the hanging line — whether it came from a phone standing in the room, from the editor, or from a script. Drag one into the void and it goes to the nearest free slot instead: you still choose where on the wall it hangs, you just cannot choose nowhere.',
            'The slots are a shape, not a stock. When the wall fills, the next photo starts a new bay and the room grows outward, so a jam never runs out of places to hang. Delete a photo and its slot is free again the moment it goes.',
            'The rule lives on the server, which is what makes it a rule. Every edit passes through it, so nobody sees a differently arranged room and no client can talk its way around it.',
            'Two things stay under your hand. Anything you pin keeps its place and takes no slot — that is how a QR code sits on its lectern instead of being hung as an exhibit. And the whole thing is a switch: turn build zones off and every picture stays exactly where it is, in a room that is free space again.'
        ],
        tags: ['room', 'space', 'jam', 'placement', 'build zones', 'photos', 'arrange'],
        updated: '2026-09-03'
    },
    {
        id: 'nodes-one-bar',
        category: 'Editing',
        title: 'Nodes: one bar, one Help sheet, one opening view',
        summary: 'The node canvas has one 40-pixel bar, a ? for Help, your account as its last square, and a canvas that opens the same way every time.',
        body: [
            'On a project\'s node canvas the tools sit in the same bar as every other surface — there is no second toolbar under it, and the project is named once. On the right, in one style of small square cells: Scene, the node count (it opens the outliner), Chat, ? (Help) and ⋯. Your account is the last square of the bar; it no longer floats over the canvas. Standing inside a node, the bar shows ← Back (Esc) and where you are. Projects, Spaces and the Wiki are in the ⋯ menu.',
            'Help is one sheet, with no tabs. Press ? or the ? cell. Its first line is about the canvas you have open — “5 nodes · nothing wired yet” — followed by seven lines: Make, Wire, Open, Back, Move, Zoom, Delete. Every key on it is read from the canvas\'s own key table, and “Every key and mouse action” lists the rest.',
            'The zoom strip is one small row at the bottom left: − 100% + Fit. Press the percentage to return to 100%; H fits everything, F frames the selected node. On a touch screen it is Fit alone, because you pinch.',
            'The canvas opens with every card in view, the first card 24 pixels from the top-left corner, and never larger than 100%. It waits for the card font to arrive, so the same project opens at the same zoom every time. Card text is 13 units; when the zoom would make it smaller than 11 pixels on screen the card shows a summary instead (its title, each group\'s name and row count), and below half size just its title. A fit therefore always shows every card — there is no “showing 3 of 5”.'
        ],
        tags: ['nodes', 'raw', 'bar', 'help', 'zoom', 'fit', 'account', 'canvas', 'opening view'],
        updated: '2026-10-05'
    },
    {
        id: 'raw-zen-workspace',
        category: 'Editing',
        title: 'A canvas with nothing on it',
        summary: 'A new canvas opens bare. One gesture summons everything else — panels, the help, even the toolbar itself.',
        body: [
            'A new canvas has no toolbar, no zoom buttons, no help or chat button. There is the canvas, whatever nodes you place, and nothing else sitting there waiting to be needed.',
            'A first visit opens on a clean, empty canvas — one sentence, one offer. “Build an example” builds a worked example (a scene, a light, a cube with a colour wired in) the moment you ask for it, and only then: choosing the demo is your act, not the product’s.',
            'Everything is one gesture away. Press ⌘K (Ctrl+K) or just / — on a touch screen, double-tap the empty canvas. The same panel opens either way: type what you want and press Enter.',
            'That panel creates nodes and summons everything else from the same list. "Help", "Chat", "Outliner", any window you closed, and "Show the toolbar" to bring it back. Summoning rows sit at the top, so with the toolbar hidden they are never more than a keystroke away.',
            'Zoom still works as it always did: the wheel on a computer, and on a phone the zoom buttons stay in the corner — faded until you reach for them, because on a touch screen they are the only way to zoom.',
            'The bare start lasts exactly as long as the canvas is bare: the moment your first node lands, the toolbar appears on its own — the Scene button and the node count belong on screen once there is a scene to look at. A toolbar you explicitly turned off stays off; only the automatic bare start lifts itself.',
            'Each canvas remembers its own choice, on this device. A canvas you already arranged keeps its toolbar; only new ones start bare. Turning the toolbar on or off on one canvas never changes another, and never changes what anyone else sees.',
            'The faint di.iiii wordmark at the bottom is the way home — it links to the landing page. With the toolbar up, the ⋯ menu also offers Spaces and the Wiki, so the canvas is never a room without doors.'
        ],
        tags: ['raw', 'canvas', 'workspace', 'zen', 'minimal', 'palette', 'shortcuts', 'ui', 'starter'],
        updated: '2026-08-21'
    },
    {
        id: 'reading-the-workspace',
        category: 'Editing',
        title: 'Reading the canvas: what each colour means',
        summary: 'Grey is furniture, colour is your work, and cyan means you touched it. Once you know the three, you can read a canvas without reading a word.',
        body: [
            'Everything on the canvas is one of two things. Your work — the nodes, their wires, the scene — carries colour. The furniture around it — windows, the palette, the toolbar, the zoom buttons — is grey and stays out of the way. Before 18 August 2026 they all wore the same cyan outline, so a floating window looked exactly like a node card and nothing showed which was in front.',
            { list: [
                'Grey edge — furniture. A window, the palette, the toolbar, a button waiting to be used. It floats above your work and it is not part of it.',
                'Coloured edge — a node, in its family\'s colour: yellow for values, purple for the scene, pink for the panels that watch, blue for what you bring in, and so on. The card\'s little square icon carries the same colour, so the family is readable at a glance instead of spelled out in small type.',
                'Cyan — you. Selected, hovered, or focused. Because nothing else is cyan any more, the thing you are working on is the brightest thing on screen.',
                'Port colours — the kind of value a wire carries: a colour, a number, a texture. Unchanged, and the wires match their ports.'
            ] },
            'A window shows a stripe along its top edge in the colour of the node it belongs to, and names that family above its title — "the scene", not the code\'s internal name. So when you open a Scene node\'s window, the purple stripe ties it back to the purple card sitting on the canvas behind it: one node, two views of it.',
            'Windows also tell you their state now: a pinned window says so in its header, and the buttons in a window header are quiet until you reach for them, with Close turning red so it never gets pressed by accident.'
        ],
        tags: ['raw', 'ui', 'colour', 'families', 'windows', 'nodes', 'reading', 'design', 'canvas'],
        updated: '2026-08-19'
    },
    {
        id: 'scan-a-place',
        category: 'Spaces & access',
        title: 'Scanning a real place into a space',
        summary: 'Walk a hall with your phone and di.iiii collects the footage into the space as you go — no second app, nothing to export, and the 3D copy is built from it afterwards.',
        body: [
            'A space is a place. If you have a real one — a factory hall, a theatre, a foyer — you can walk it with a phone and have it become a space you can stand in. Press "Scan a place" on the new-space form and the camera opens on the space it just made, at diiii.xyz/{space}/scan.',
            'The walk is recorded in thirty-second pieces and each piece goes up the moment it closes, so a lift shaft or a dead bar costs you thirty seconds rather than the whole walk. Photographs go up one at a time. Everything lands on a wall in the space\'s own footage room — open it on a laptop while somebody walks and you will watch it fill. Anyone with editing access to the space can add to the same wall from their own phone, so two people can walk one hall from both ends.',
            'The camera coaches while you walk, because footage cannot be re-taken once you have left the building:',
            {
                list: [
                    'Walk slowly. Slower than feels right — it says "slower" when the picture starts going soft.',
                    'Keep the floor in the picture. It is what stands the room up, and the page says so when you have been pointing above the horizon for a couple of seconds.',
                    'Circle every pillar, all the way round. One viewing angle of a wall is a hole in the copy.',
                    'Nobody in the shot.'
                ]
            },
            'A ring of 36 marks fills as you turn, and it is labelled "directions covered" because that is honestly all it counts: you could stand still in a doorway and fill every mark having seen nothing of the hall. What it does catch is a walk that never looked back. If the phone will not give a compass the ring says so and everything else works as it was.',
            'The last step asks you to measure ONE wall with a tape and type the number in metres, and to photograph that wall. Nothing in a reconstruction knows how big a room is — a hall and a model of a hall are the same pile of numbers — so without that number the room walks at a size nobody chose, and the page tells you so in capitals until you give it. The number and the photograph both stay in the footage room, so anyone can check one against the other later.',
            'Once there is about a minute of walking, or forty photographs, "Make the hall" appears. Building the copy runs a reconstruction on a graphics card for the better part of an hour, so it happens on the studio machine and nowhere else: on diiii.xyz the button says the copy is built there instead. The footage still collects wherever you walked — that is the point of collecting it into the space rather than into an app on the phone — and the copy can be built from it afterwards.',
            'When it finishes, the hall arrives as another room in the same space, standing on its floor at the size you measured, with a door you arrive at. The footage stays beside it. A visitor can walk the hall and then walk into what the hall was made of.',
            'On an Android phone in Chrome, a second button appears: "Scan in AR". It uses the phone\'s AR tracking, so the camera view is painted as you go — green where the shots have seen a wall or a floor well, yellow where it is thin, red where part of the place was found but no shot covers it. A small map of the place from above draws your path, a dot per shot and the gaps. A square on the floor breathes where the next shot is needed, and an arrow says where to point. "Slower", "too close" and "too dark" appear BEFORE a frame is taken, and no frame is kept while one of them is up — the shots are taken for you when the phone is still enough.',
            'An AR walk knows its own size: the tracking is in metres, so the hall needs no tape. Every shot is saved with where the camera stood and which way it pointed, in one pose file per walk beside the shots, which the build uses. The AR shots are about the size of the phone\'s screen, not 4K; for the sharpest footage, walk with the camera too. Add ?ar=play to the scan address to watch a recorded walk on any screen.',
        ],
        tags: ['scan', 'scanning', 'place', 'hall', 'venue', 'phone', 'camera', 'photogrammetry', 'walk', 'footage', 'sources', '3d', 'model', 'reconstruction', 'meshroom', 'measure', 'tape', 'theatre', 'factory', 'space', 'room', 'polycam', 'lidar'],
        updated: '2026-10-23'
    },
    {
        id: 'patch-sheet',
        category: 'Spaces & access',
        title: 'The patch sheet: what the light engineers plug by',
        summary: 'Every lamp in a room that has a fixture type is on one printable sheet — fixture number, type, mode, position, universe, address, circuit and watts — at diiii.xyz/{space}/patch/{project}.',
        body: [
            'A lamp in a room can say which real fixture it is: its type (the code on the rental list), its DMX mode, and where it hangs. On a machine with the lighting desk, such a lamp is patched on the desk the moment you place, copy or delete it — the desk picks the next free address in the universe, the way a console does — and the room writes down what the desk decided. Only a change you make patches: opening a page, refreshing it, or somebody else looking at it never touches the desk or the show.',
            'The sheet reads the room alone, so the link works for anybody who can open the space, on any tier, with no desk. It lists the patch by universe and address, the fixture types, the power by circuit and every flag. Print gives A4 pages; Patch CSV and Power CSV give the same tables for a spreadsheet.',
            'A flag is a word, never a colour, so it survives a black-and-white printer:',
            {
                list: [
                    'mode unknown — nobody has told us the fixture\'s DMX mode, so it has no address. None is invented.',
                    'channel list owed — the width of the mode is known, what each channel does is not yet.',
                    'overlap — two lamps claim the same channels. Nothing is moved for you.',
                    'desk differs — the room and this machine\'s desk disagree about where a fixture is. Someone has to choose.',
                    'power assumed — no datasheet gave the watts.'
                ]
            },
            'The power column is the datasheet maximum on 16 A circuits loaded to 80%. It is a planning figure, not an electrical design.',
            'For the engineers\' console the same rig exports as an MVR file with a GDTF file per fixture type (scripts/rigbuild/export-mvr.mjs).'
        ],
        tags: ['patch', 'patch sheet', 'dmx', 'universe', 'address', 'lighting', 'rig', 'fixture', 'mvr', 'gdtf', 'console', 'power', 'circuit', 'print', 'csv', 'light engineer', 'crew'],
        updated: '2026-10-01'
    },
    {
        id: 'lighting-plot',
        category: 'Spaces & access',
        title: 'The plot: build the rig from above, the room beside it',
        summary: 'diiii.xyz/{space}/plot/{project} draws the rig from above like a lighting plot — the hall, its columns and zones, the truss, towers, decks and every lamp with its number and address — and you build on it; the 3D room beside it follows.',
        body: [
            'The plot is the rig drawn the way a lighting designer draws it: the hall seen from above at its real size, its walls, columns and grid, the dance floor and the DJ place, the machinery on the floor and what hangs over it dashed. Each lamp is a symbol for its type at the point it hangs from, with its unit number inside and its console number and universe.address beside it. The key and the title block say what is there, how many channels each universe uses and how much power the rig draws.',
            'On the left is a rail: select, truss, tower, deck, fixture, fx and measure. Drag on the plan with truss to draw a run — it is laid in 3, 2 and 1 m pieces end to end. Click with tower near the end of a truss and the tower stands under it, built to the truss\'s height. Click with fixture near a truss and the lamp hangs at the nearest clamp point. Everything snaps: truss end to truss end, tower top, deck edge, a 0.5 m grid. Type exact numbers in the inspector when you want them — length, height, x, z, turn.',
            'A new lamp is patched on this machine\'s desk as soon as you place it, like in Studio: the number and the address appear beside it. Opening the plot never patches anything — a room that arrived unpatched (a bundle from another machine) stays as it is until you press patch the room on the desk, in the title block. Select several and press patch this group to lay them out again as one block. Two lamps on the same channels are drawn in a dashed box with a !, and the inspector says what the desk said.',
            'The room beside the plan is the same room as in Studio, showing what is selected. On a phone the plan fills the screen; plan and room are one tap apart, and the tools and the inspector are in a sheet you pull up.',
            'Moving around the plan: the mouse wheel zooms to the pointer; on a touchpad two fingers move the plan and a pinch zooms; on a phone one finger moves it and two pinch. The + − fit buttons at the plan\'s bottom left, and the keys + - 0, zoom without a wheel or a second finger.',
            'Undo and Redo are buttons at the foot of the plan, beside the zoom — and in build mode next to the build switch — so a lamp or a truss you deleted by mistake comes back with a finger on a tablet, no keyboard needed. Ctrl+Z and Ctrl+Shift+Z do the same. A read-only visitor has no buttons, because there is nothing for them to undo.',
            'Print sheet 1 gives the plot on A3 or A4 at a true scale with a scale bar — the whole rig, or just what is on the screen for a close-up of the stage. Sheets 2 and 3, the patch and the power, are the patch sheet. Print at 100%, not "fit to page".',
            'The hall comes from the model it was built from, never drawn by hand. The plot makes no load or rigging calculation: a truss end with no tower under it is marked free, and the real hang needs a rigger\'s sign-off.',
            'A run may slope: a line hung from a crane on picks of different height (MOLEN\'s "cut", 12 m at 15°) is one run, and its clamp points follow it — a lamp on it sits at its real height, the looks reach it, and the plan draws its footprint (its length × the cosine of the slope). Its heights, picks and loads come from the rig file, which states them with their sources; the plot still makes no calculation of its own.'
        ],
        tags: ['plot', 'lighting plot', 'plan', 'cad', 'truss', 'tower', 'deck', 'stage', 'rig', 'fixture', 'lamp', 'dmx', 'patch', 'address', 'print', 'a3', 'scale', 'room', 'build', 'light engineer', 'crew', 'rp-2'],
        updated: '2026-10-28'
    },
    {
        id: 'rig-cards',
        category: 'Spaces & access',
        title: 'The cards: deal the rental list onto the rig, play the looks',
        summary: 'diiii.xyz/{space}/cards/{project} shows the rental list as cards — placed and ordered for each type — and deals them onto named positions; the patch fills in per universe beside them, and the rig\'s looks sit on a cue list: GO, and the room follows.',
        body: [
            'On the left is the rental list: one card per fixture type, with how many are on order and how many are in the rig. A dashed card is a type whose DMX mode the rental house has not sent yet: it can be placed, but it gets no address.',
            'In the middle are the positions: the truss header, the tower ladders and tops, the line behind the stage, its flanks, the pit, the column bases, the column faces and the backdrop. They come from what the room already has, the truss, towers and decks and the hall\'s own plan; nothing is drawn by hand. Pick a card and press deal here: the lamps land evenly and mirrored, or in pairs from the stage along a row of columns, and the desk patches the card as one block. Tap a free slot to hang just one; take back removes them.',
            'On the right are the patch bars, one per universe: solid where lamps are, hatched where two claim the same channels (press move to next free), dashed for what is still to place.',
            'Underneath is the cue list. Put the looks on it and send them to the desk; GO fires the next look on the desk, from here or from /light, and the room tab shows every lamp aimed and coloured by that look. On a phone: tap a card, then tap a slot.',
            'What it cannot do yet: send the looks as DMX to real fixtures (each fixture\'s channel list is still owed by the rental house), and take GO from the engineers\' own console (that waits for console input).'
        ],
        tags: ['cards', 'rental', 'rental list', 'deal', 'position', 'truss', 'column', 'patch', 'universe', 'dmx', 'looks', 'cue', 'cue list', 'go', 'timeline', 'rig', 'fixture', 'light', 'room', 'phone', 'light engineer'],
        updated: '2026-09-28'
    },
    {
        id: 'rig-build-3d',
        category: 'Spaces & access',
        title: 'Build the rig in the room, like Minecraft — and the crew link',
        summary: 'diiii.xyz/{space}/build/{project} puts you in the room on foot. Press B and a hotbar of truss, towers, decks and the rental list\'s fixtures appears: aim, and a dashed outline shows where the piece will snap; click to place it. Every lamp carries its address in the air. /{space}/crew/{project} is the same room, read only, for the light engineers.',
        body: [
            'Walk as in any room: WASD and the mouse (click once to take the mouse, Esc gives it back), F to fly. B turns walking into building. The hotbar holds truss 3, 2 and 1 m, a tower, a 2 × 1 m deck, and every line of the rental list with how many are placed and how many are on order. Pick with 1–9 and 0, or the wheel. When all of a type is placed the slot says none left and the room will not take one more — remove one to hang it elsewhere.',
            'Aim at what you are building on. A lamp hangs at the nearest clamp point of a truss, or stands on a deck or the floor. A truss aimed at a tower sits on its top; aimed at another truss it continues it from the nearer end; aimed at the floor it hangs at the height Q and Z set. A tower aimed under a truss end stands on the floor and is built up to it. A deck joins the edge of the deck you aim at. R turns a piece a quarter (Shift+R 15°). Right-click removes what the crosshair is on, with the lamps hanging on it.',
            'Placed lamps are patched by the desk on this machine a moment later: the tag above each one says its fixture number and where its channels start, like #36 U2.025. A clash shows on the lamp itself, with a ! and a dashed tag. Click a tag, or aim at a lamp and press I, for its whole patch in a side sheet. For exact numbers, press Esc after placing: the inspector opens on what you placed, and takes x, z, height, turn, a truss run\'s length, a lamp\'s mode and address.',
            'On a phone: the left half of the screen is the walking stick, a swipe on the right half looks, the crosshair is your hand. The buttons on the right place, remove (del), turn and raise or lower (up, dn); the hotbar scrolls sideways under your thumb.',
            'Every rig page carries the same row under the bar, in the order a show is made: room · 1 equipment · 2 build · 3 plot · 4 cards & looks · 5 patch sheet · 6 crew link · light desk. Beside each step it says what the project holds (104 on order, 46 of 104 addressed · 4 to decide); the step before and the next step sit at its two ends. On a phone the row folds to back · the step you are on · next, and a tap on the step lists all eight. In a room, on a di.iiii on your own machine, the same row sits under the bar, and its next is the step the show is waiting on; the Studio has Rig on its bar, and the light desk, opened from a rig page, leads back to it. The row hides while the mouse is taken for walking or building, and comes back with Esc. The first time you press B, the keys are listed once; H brings the list back.',
            'The crew link (the crew link step) is the same room for the light engineers: tags on, walking only, nothing can be changed, and a clash is tagged from anywhere in the hall. The patch sheet is one tap away. A private space still needs them signed in or invited.',
            'An empty page says what is missing and offers the next step as a button. No rental list: “pick the equipment”. Nothing to hang lamps from: “build on the plot” or “build it in the room”. No hall on the plot: “load the hall plan” takes the hall’s plan file (hall.json) from your computer and draws it. No looks: “make a first look” points every lamp at the stage centre in open white, and “load looks from a rig file” takes a rig file’s looks. No scenes: “put looks on the cue list” opens the cards. What a button writes is one step you can undo; a visitor who may only look sees the links, not the buttons.',
            'It is the same rig as the plot and the cards: what you build here shows there, and the other way round. It makes no load or rigging calculation.',
            'Hand the link to a colleague. On a PUBLIC space, somebody who is not a member of it (signed out, or a guest) opens the plot, the cards and the equipment list read only, with one line at the top: “View only — sign in as a member of this space to change the rig.” They can look, select, measure, open every item card and play the cue list in their own tab; nothing they press is written. The build link hands them the crew view. A PRIVATE space still asks them to sign in. Members change the rig exactly as before.',
            'On diiii.xyz and dev.diiii.xyz there is no light desk (it runs on a di.iiii on your own machine), so the rig pages say so in one sentence where the desk would be: “The light desk runs on a local di.iiii; this page shows the plan without it.” The makers’ manuals kept on the studio’s own machine are not on the website either: each item card links the maker’s page instead.'
        ],
        tags: ['build', 'minecraft', 'first person', 'walk', 'hotbar', 'truss', 'tower', 'deck', 'snap', 'rig', 'fixture', 'lamp', 'patch', 'address', 'tag', 'crew', 'light engineer', 'phone', 'rental list', 'steps', 'workflow', 'next', 'rig tools', 'navigation'],
        updated: '2026-10-29'
    },
    {
        id: 'rig-equipment',
        category: 'Spaces & access',
        title: 'The equipment list — pick what the show takes, see what each thing is',
        summary: 'diiii.xyz/{space}/equipment/{project} (or E in build mode) is the show\'s inventory: every device the rental house holds, and more, as tiles. Open one for its card — a picture, what it is in plain words, what it does in a show, what it needs, real alternatives — then take it or skip it and say how many. The order tab costs it by the rental house\'s own day rule and prints an A4 order.',
        body: [
            'The list starts from the rental house\'s spreadsheet and is yours from there. Tiles are grouped: Lights, Lasers, Effects, Control & power, Structure, Nodes & cables. A bold tile is taken ("taking 12 / 18 available"); a pale one is on the price list but not taken; a dashed one has no DMX mode known yet.',
            'The card says what the device is for someone who has never seen one, what it does in a show, what it needs (CO₂ bottles, spark powder, fluid, a laser safety officer, a rigging sign-off), its specs and two or three real alternatives, each line with its source. "see it" plays a small looping picture of the effect. The picture is our own render of our own model ("3D model"), or a freely licensed photo with its author.',
            'Every card says whether the rental code was checked: CONFIRMED (the code is printed on the maker\'s own page), PROBABLE (the same product under another code), EQUIVALENT (not traced — what you see is a named stand-in, not the rental unit) or UNKNOWN, with the evidence link and the date. "maker\'s photos" links the maker\'s own page. DOCUMENTS lists the user manual, DMX chart, datasheet and safety sheets: a file the maker offers for download opens the copy kept on the studio\'s own install (internal reference, © the maker); anything else links the maker\'s page. A stand-in\'s manual says so, and its DMX chart is never used for the patch.',
            'Take or skip on the card, and set how many with − and +. If you lower a type below what is already hung, it asks: remove the last ones placed, pick which, or keep them flagged "over the order". Removed lamps leave the plot, the cards, the room and the desk. Undo takes the whole step back.',
            'Something the rental house does not have: "+ type from OFL" searches the Open Fixture Library through the desk (a local di.iiii) and brings its channels and licence; "+ item" adds anything that is not a lamp — a network node, a splitter, cables — which is counted and costed but never patched. Each line says where it comes from: the rental house, your own, or another supplier.',
            'The order tab: set the rental dates; day 1 is at the full rate and each further day at half, as the rental house\'s sheet says. It totals the cost, the power and the universes, lists what we still need from the rental house (DMX modes, channel lists), downloads a CSV and prints an A4 order. In build mode, E opens the same inventory over the room; drag a tile onto the hotbar, or tap "to hotbar" on its card.'
        ],
        tags: ['equipment', 'inventory', 'rental', 'rental list', 'order', 'quote', 'cost', 'item', 'card', 'co2', 'haze', 'hazer', 'laser', 'alternatives', 'open fixture library', 'ofl', 'node', 'art-net', 'hotbar', 'minecraft', 'phone', 'csv', 'print', 'manual', 'datasheet', 'dmx chart', 'safety', 'verified', 'confirmed', 'equivalent', 'photo'],
        updated: '2026-09-28'
    },
    {
        id: 'rig-versions',
        category: 'Spaces & access',
        title: 'Rig versions — the same hall lit three ways, a switch to compare',
        summary: 'A rig can come in versions — for MOLEN: minimal, middle and full — each its own project in the space, beside the rig as ordered. On any of them a row of links at the top left of the room (As ordered · Minimal · Middle · Full) opens the others from the same camera, so you choose by looking.',
        body: [
            'Each version is a whole rig: its own lamps, equipment list, patch, looks and plot. The plot, the cards, the equipment page, the patch sheet and the build view all work on a version exactly as on the rig as ordered. Nothing is shared between them but the hall.',
            'The switch shows only on a project that is one of a set, and only in the view (not while walking). The one you are on is lit. They are plain links: open one in a new tab to put two side by side.',
            'A version\'s looks can say where there is NO light: a look sets each group of lamps to a level, and 0 is out — the beam gone from the air, nothing on the columns. That is how a look like "blackout + one beam" or "strobe hit" is written. Resting the room on a look writes its aims and colours only; the levels are played by the desk.',
            'A visitor sees only the versions that are public, with their public names; a version that is private, and its notes, stay out of the row.',
            'Strobes, blinders and hazers are not on the rental house\'s list; a version lists them as lines from another supplier, each with two or three real products to choose from, and no price until one is quoted.'
        ],
        tags: ['versions', 'rig', 'minimal', 'full', 'compare', 'switch', 'looks', 'level', 'blackout', 'strobe', 'blinder', 'hazer', 'haze', 'underground', 'molen', 'equipment'],
        updated: '2026-10-20'
    },
    {
        id: 'smart-view',
        category: 'Spaces & access',
        title: 'Smart view — see into a building from anywhere',
        summary: 'In a room that has a building in it (a place, like a scanned hall), the view keeps the room in sight: what stands between you and what you look at fades, from outside the roof and the near walls are cut away, and the project\'s views take you straight to a named camera — eye height in the crowd, the plan, a section, the rig. Each project chooses which views its visitors get. X-ray ghosts the building and leaves the rig solid.',
        body: [
            'It turns on by itself wherever a room holds a building: a place made by the place pipeline, or a model big enough to hold the rest of the room. Every other room is exactly as before.',
            { list: [
                'In the way: when a wall, a column or a machine stands between the camera and what it looks at, the part of it in front of that point fades (about 85 % gone, as fine dots), and comes back when the view is clear. Only the building fades — never a lamp, a beam or the rig.',
                'From outside: step the camera out of the building and the roof and the walls facing you are cut away, like a model with its lid off; the haze stands back as far as you are outside, so the inside stays lit. Step back in and it closes again.',
                'Six views are built in, keys 1–6: Floor (eye height in the crowd), DJ (from the riser, up at the rig), Top (the plan, straight down), Side (the room cut along its length through the rig), Rig (the lamps close), Crane (high over the crowd). They come from the room and the rig.',
                'Each project chooses its views, in Studio → Project → Views. A live view is a button visitors get; a work view stays in Studio. A new project starts with two live views, Floor and Top; tick any other to give it to visitors, hide a built-in you never want, or stand the camera where you like and add it as a view of your own (it starts as a work view).',
                'A project that is one version of a production shares its views with every other version: change them in one and they change in all.',
                'X-ray (the button, or Alt+Z): the building drawn as a faint ghost with its edges and the roof left out, the rig at full strength — for checking what hangs where and where it points.',
                'Cut (the fifth switch, 2026-10-15): from outside, the roof and the walls that face you are cut away so the room reads as a model; switch Cut off and the building stands whole, lit outer walls and all. Like the other switches it travels in the address as ?layers= (for example ?layers=roof,walls,machines,outside is the whole building).',
                'A link can open on a live view: add #view-top (or the id of any other live view) to the room\'s address.',
                'For a visitor, the camera never goes under the floor and never wanders off into the dark: it stays within reach of the building, and the point it circles stays inside it.',
                'Zoom never stops: past the closest the camera may come to the point it circles, the wheel (or a pinch) carries both forward together, so you can scroll your way down the hall.'
            ] },
            'In Studio every view, live and work (a work view has a dashed edge), and X-ray sit at the top of the viewport and the keys act on the pane under the pointer; a number a cue already uses stays the cue\'s. Studio keeps no camera limits, so you can still look up from under a thing.',
            'Walking and flying, the fixed opening shot and headset entry are unchanged.'
        ],
        tags: ['view', 'views', 'camera', 'smart view', 'cutaway', 'section', 'x-ray', 'xray', 'transparent', 'occlusion', 'fade', 'walls', 'roof', 'outside', 'top', 'plan', 'dj', 'crane', 'rig', 'presets', 'live view', 'work view', 'production', 'hall', 'place', 'zoom', 'scroll', 'pinch'],
        updated: '2026-10-13'
    },
    {
        id: 'room-render-studio-tech-show',
        category: 'Spaces & access',
        title: 'Studio, Tech and Show — what a room is drawn for',
        summary: 'One room, three renders. Studio is the building view where you make it. Tech is the crew\'s view in the live show: only the rig as plain shapes. Show is the room as the audience sees it — the public link and the Studio\'s Preview. Quality (Low / High) is separate: it says what the device can carry.',
        body: [
            'On a room page, open Display and pick Tech or Show. Show is where every visit starts. Your pick is kept for this tab; `?render=tech` or `?render=show` in an address opens the room that way.',
            { list: [
                'Tech draws only the show\'s things: the lamps, every beam as a plain flat cone in its colour, every laser as plain lines to the first surface they meet, the floor, the stage and the hall in plain grey.',
                'Tech leaves out the haze, the fog, the glow (bloom), shadows, the floor\'s reflection, textures, the machines, the outside and every other object.',
                'Show draws the room with its own air and glow, the lasers as lines with their halo — the showcase anyone with the link sees.',
                'The Studio\'s Preview button opens the room page in Show.',
                'Your saved room is never changed: Tech and Show draw a copy.'
            ] },
            'With Quality: the render is drawn first, then Low takes off what a phone cannot carry. Tech is light already, so Tech on Low only draws at one pixel per screen pixel.',
            'The Scene window\'s Light environment rows (haze, ambient, exposure, bloom, surfaces) are what Show and the Studio draw. Tech keeps only the exposure, so the crew reads the same schematic in every version.'
        ],
        tags: ['render', 'tech', 'show', 'studio', 'preview', 'display', 'schematic', 'crew', 'live', 'showcase', 'lasers', 'beams', 'room'],
        updated: '2026-10-15'
    },
    {
        id: 'room-quality-lite-full',
        category: 'Spaces & access',
        title: 'Low and High — a room light enough for a phone',
        summary: 'A published room is drawn at two qualities. High is the work renderer: every lamp a real light, shadows, bloom, the floor\'s reflection. Low is what everyone else sees: the same room following the same desk, light enough for a phone. The High / Low button under Walk / Fly switches between them.',
        body: [
            'Who gets which, by itself: a desktop with a real graphics card starts in High; a phone or a tablet, and a machine with no graphics card (a software renderer), start in Low (since 2026-10-15; before, every visit started in Low). The button changes it and this browser remembers the choice; ?quality=low or ?quality=high in the address (the old ?quality=lite and ?quality=full still open) wins over both.',
            { list: [
                'Low keeps every beam and its lens, and the haze — the light you see in the air.',
                'The light falling on the room comes from four real lights that follow the lamps that matter most in the look that plays, so the floor and the walls still answer the show.',
                'Low leaves out shadows, bloom, the floor\'s reflection and edge smoothing, and draws at one pixel per screen pixel.',
                'Your saved room is never changed: Low draws a copy.'
            ] },
            'Measured on a laptop\'s built-in graphics, a 70-lamp room: High still had nothing on screen after a minute of preparing its shaders; Low drew the hall and the beams in seconds and ran at over 200 frames a second at phone size.',
            'The real lights never depend on this: the desk sends DMX from the server on its own clock, whatever any screen is doing.'
        ],
        tags: ['low', 'high', 'lite', 'full', 'quality', 'phone', 'mobile', 'performance', 'fps', 'lag', 'slow', 'shadows', 'bloom', 'output', 'visitor', 'molen', 'rig', 'room'],
        updated: '2026-10-15'
    },
    {
        id: 'rig-show-loop',
        category: 'Spaces & access',
        title: 'A show that loops — the cue list played by the desk, the room following it',
        summary: 'A rig\'s looks on its cue list, each with a fade and a hold, played by the lighting desk on its own clock. Switch LOOP on and after the last cue it goes back to the first — with no page open. The room follows: every lamp posed and lit by the look the desk is playing, faded between cues, strobes as flashes.',
        body: [
            'The cue list lives on the cards page (cards & looks). GO sends the list to the desk and starts it; the desk runs the timer, so two open pages never fire twice and the show keeps going when every tab is closed. STOP stops the timer and leaves the look up. The LOOP switch beside GO is saved with the project. /light shows the same list with GO, back, stop and loop.',
            'The room (/{space}, the Studio, the build view) draws the lamps as the desk\'s look poses them and fades between two looks over the cue\'s fade. The column wash that is baked in follows the look: out in a dark look.',
            'Strobes and blinders draw as a flash, not a cone: the face blows out white (a blinder warm) and one shared light puts the flash on what they face, ten times a second while the look has them on. Every screen flashes on the same beat.',
            'Nothing here sends DMX. The desk\'s OUTPUT stays off until you switch it on; the looks carry the fixtures, and their DMX values wait for each type\'s channel list.',
            'Online, with no desk (dev.diiii.xyz, diiii.xyz): the show plays by the clock. The project keeps the moment the list started, and every visitor\'s room works out which cue is on from the time — so everyone watching, anywhere, sees the same look at the same moment, with no account. A small SHOW chip in the corner names the look; tap it for the whole loop. On your own machine with the desk running, the desk leads instead. To start a show online: node scripts/rigbuild/show-clock.mjs --api <tier>/serverXR --project <id> --epoch now.'
        ],
        tags: ['show', 'loop', 'cue', 'cues', 'go', 'stop', 'fade', 'hold', 'strobe', 'blinder', 'flash', 'desk', 'light', 'rig', 'molen', 'underground', 'clock', 'online', 'hosted', 'sync'],
        updated: '2026-09-28'
    },
    {
        id: 'rig-visualiser',
        category: 'Spaces & access',
        title: 'The visualiser — the light desk beside the room, the room drawn from its DMX',
        summary: 'Operate the lighting desk and watch the 3D room answer: heads turn with pan and tilt, colours change, strobes flash, cues play. Side by side in one window, or in two windows — on one machine or two.',
        body: [
            'Open it from the rig row (visualiser) or the desk\'s top bar (Visualiser): /{space}/visualise/{project}. The desk is on one side, the room on the other. Drag the line between them; swap; desk only or room only; ↗ opens either side in its own window, and it stays in sync because both read the desk.',
            'Two windows work the same without the page: /light in one window and the space (/{space}) in another — on this machine, or on another computer on the network pointed at the same install. Tip: a laptop that runs hot can keep the desk, and the room can run on a stronger machine.',
            'What the room follows: every lamp joined to a desk fixture whose channel list is known — dimmer, colour (RGBW or the colour wheel), shutter and strobe rate, zoom, pan and tilt (16-bit, over the fixture\'s own range). Gobo and prism are noted, not drawn yet. While the desk is live, the DMX wins over a look; the looks themselves go to the desk as DMX, so a playing show looks the same.',
            'A console works too: turn Input on (Setup → Input) and send Art-Net or sACN; the room follows the console.',
            'MOLEN\'s channel lists are ASSUMED — taken from the closest documented equivalent\'s manual, because the maker publishes none. The page says so, and so does the patch sheet: verify each on the rental unit. The real lists replace them when the rental house sends them.',
            'Measured on the studio\'s own machine: a fader move shows in the room in about 34 ms, a console packet in about 38 ms. The desk\'s OUTPUT stays off unless you switch it on — nothing here drives real lights by itself.'
        ],
        tags: ['visualiser', 'visualizer', 'split', 'two windows', 'desk', 'light', 'dmx', 'art-net', 'sacn', 'console', 'pan', 'tilt', 'colour', 'strobe', 'rig', 'molen', 'assumed', 'channel list'],
        updated: '2026-09-29'
    },
    {
        id: 'rig-scenes',
        category: 'Spaces & access',
        title: 'Scenes — the deck (A) and the cue timeline (B), synced with the other copy by a file',
        summary: 'The show\'s scenes on one page, two ways: A is a deck of scene tiles with four controls each (intensity, colour, speed, strobe on/off) and a small preview; B is the loop as a timeline. Undo, restore last good, and sync with the other organizer\'s copy through a file.',
        body: [
            'Open it from the rig row (scenes): /{space}/scenes/{project}. A scene is one cue of the show\'s loop with its look; a look no cue plays is shown as a spare, outside the loop.',
            'A · SCENE DECK: tap a tile, then set its intensity, colour, speed (the fade into it) or strobe (the blinder on or off). A slider writes once, when you let go. PLAY THE LOOP, NEXT SCENE and LOOP play only in this page\'s preview; the hall plays the show clock. The preview flashes a strobe at most 3 times a second and not at all when your system asks for reduced motion.',
            'B · CUE TIMELINE: the loop drawn by its holds. Tap a cue to edit its look with the same four controls. The timeline is read only: changing a hold (retime) is not a control yet, because it could take the loop outside 60-90 s.',
            'Some changes are refused, and the page says why and writes nothing: a laser lit without its laser safety sign-off, a lamp\'s aim moved, a loop taken outside 60-90 s.',
            'UNDO takes back the last change. RESTORE LAST GOOD goes back to the show as it was when the page opened, when you pressed MARK THIS AS GOOD, or just before you last took a scene from the other copy.',
            'Sync with the other copy: EXPORT downloads this copy\'s scenes as a file. SYNC FROM A FILE reads the other copy\'s file and marks each scene SAME, CHANGED HERE, CHANGED THERE or CHANGED ON BOTH, from content hashes and the last sync this browser remembers (not from clocks). Reading changes nothing. TAKE THEIRS keeps a restore point first; KEEP MINE changes nothing here; KEEP BOTH keeps theirs as a labelled copy outside the loop. There is no live connection between the two copies yet: the page says "Offline" and the file is the way across.'
        ],
        tags: ['scenes', 'scene deck', 'deck', 'timeline', 'cue', 'loop', 'intensity', 'colour', 'speed', 'fade', 'strobe', 'undo', 'restore', 'sync', 'file', 'export', 'rig', 'molen'],
        updated: '2026-09-30'
    },
    {
        id: 'rig-show-page',
        category: 'Spaces & access',
        title: 'The show page — everyone sees the cue, and the team chooses it',
        summary: 'A page for a phone in the hall: the cue that is on, what comes next and when, and every cue of the show as a big card. Tap one and it goes to Light; every open page shows the change within a second, with who chose it.',
        body: [
            'Open it at /{space}/show/{project} — the project\'s id or its short name. It is a plain page with no 3D, so it opens fast on a phone; "see the room" opens the room itself.',
            'At the top: the cue that is on, its act, the next cue and how long until it comes, and who chose it. Under it, the cues as cards grouped by act, each with its colours (ember, ash) as small squares.',
            'Tap a card and that cue goes to Light, the lighting desk on the local di.iiii, which keeps playing the list from there. One choice every 10 seconds for everybody, so a room full of phones does not fight over it. You can type your name at the bottom; it is shown when you choose.',
            'Who may choose is the operator\'s setting: TEAM (the members of this space — the default), EVERYONE (anyone who can see the show, a guest on a phone too) or OPERATOR ONLY. The operator is the space\'s owner, an admin, or the person at the machine. Everyone else sees the setting\'s effect, not the switch.',
            'In the room itself, one small "Scenes" control sits above the view bar. Open it and the strip lists ALL the scenes of the show, ten to a page, with ‹ › and "4 / 5" to turn the page; it opens on the page of the scene that is playing, and that card is outlined red (it always agrees with the SHOW chip: the strip reads the same source the chip does). Tap a card and the show goes to that scene and holds. Where you may not choose (the show is set to team or operator only), the card does nothing and says so when you hover it: "the show runs on its own clock". On a show that plays by its own clock there is nothing to send: a tap previews that scene for you alone, the chip says PREVIEW, and the show carries on for everyone else. Laser scenes are never sent from the strip. The audience choosing scenes is a plan for later, not built.',
            'A laser moment is never fired from this page, by anyone: its card says "laser moment — operator only". The operator fires it from the cards page or Light, after the laser safety sign-off.',
            'On a di.iiii where sign-in is off, everyone who opens the page counts as the operator; for a night with guests, start it with di up --lan --guests. On a hosted di.iiii there is no Light: the page shows the show playing by its own clock, and there is nothing to choose.'
        ],
        tags: ['show', 'cue', 'cues', 'choose', 'phone', 'remote', 'light', 'operator', 'team', 'guests', 'laser', 'live', 'molen', 'favourites', 'scene buttons', 'scenes', 'strip', 'pages'],
        updated: '2026-10-15'
    },
    {
        id: 'rig-version-switch',
        category: 'Spaces & access',
        title: 'Rig versions — the row that switches between them',
        summary: 'A show can be built in several versions — a smaller one, a fuller one — each its own project in the same space. In a room that belongs to such a set, one quiet row lists the versions that really exist, so you can look at one, then the next, and choose by looking.',
        body: [
            'A version is a whole rig in its own project: the same hall and the same show, hung differently — fewer lamps, more lamps, movers in a different place. Each version keeps its own equipment list, plot, looks and patch sheet, so changing one never changes another. The versions of one show belong to a set, and a set is only what its projects say they are.',
            'Open any version of a set and a row of names sits at the top of the room, one name per version. The version you are in is the pale one. Tap another and that version opens. The row lists only versions the space really holds and that you are allowed to see: a version that was archived, removed or is private to someone else is never a link, so a tap never lands on "Project not found". It is the same list, in the same order, from every version, so it does not reshuffle as you move between them.',
            'The scene bar never wraps (2026-10-15). From 900 px wide it is ONE row: when the names are long the version chip and the SHOW chip shorten with "…" before anything wraps; under 900 px it is two rows by design (versions, Edit in Studio and SHOW on the first; Display, Sound, Walk / Fly and the dev-copy chip on the second). The Display menu lists its items at one width, on the chip\'s left edge.',
            'The scene bar (2026-10-12). On a MOLEN-type scene everything at the top is one strip: the version switch (named v1.1, v1.1 looks, v2.6), Edit in Studio (a link to /space/project/studio), the SHOW chip, and on the right Sound, Walk / Fly, Free, Low / High and, on a dev copy, the small red dev-copy chip. The view buttons stay at the bottom in the same style; a scene may name any extra camera (Entrance, Outside) and it joins them after the six.',
            'Old (n). When a version is replaced, its earlier state can be kept as a labelled copy. Copies fold behind one button at the end of the row, "Old (2)" for two of them; tap it to open the list, tap it again to close it. The version you are standing in is never folded, so if you opened an old copy you still see where you are.',
            'A room with only one version, or one that belongs to no set, shows no row at all. While the list is still being read the row shows only the version you are in, as a label with no links.',
            'For the show. A production keeps one list of its versions in its space, and the list says what each one is: a candidate, a kept copy, a concept, archived, or the one for the show. At most one is for the show, and none is until someone chooses. Members of the space see the row in the list\'s order: the version for the show first, marked "for the show", then the candidates, then the kept copies folded, then the concepts folded; an archived version is not on the row. The row never chooses; a status is set from the terminal (scripts/production/versions.mjs). Anyone who is not a member sees the row as described above.',
            'Concepts (n). A version kept on purpose as an idea is a concept. It is never deleted and is not on the main row: all the concepts fold behind one button, "Concepts (3)" for three of them, next to "Old". Tap it to open them, tap it again to close. A concept you are standing in stays on the row. A concept is not a copy of an older state (that is a kept copy) and not archived (an archived version is not on the row at all). Set from the terminal with versions.mjs, one version or all but the named ones.',
            'Walking in the room. In walk mode the top of the screen belongs to the room\'s own header, so the row folds to a single button under it, "Versions · " and the name of the version you are in. Tap it to open the column of versions, tap a name to go there; you do not have to leave walk mode first.',
            'On a phone held upright the row does not fit beside the Walk / Fly and Sound buttons, so it takes a line of its own under them, and the show chip moves down one line. If the names are wider than the screen the row scrolls sideways, with a soft fade on the edge where it goes on. Every name and button is a 44 px tap target. Not yet: the walk-mode button has been checked in tests, not yet on a real phone screen.',
            'What it does not do: it never copies, merges or deletes a version, and it does not tell you which one is better. Making a version, and keeping a copy of one, is done from the terminal with the rig scripts (docs/architecture/RIG_BUILD.md, the versions section).'
        ],
        tags: ['rig', 'versions', 'version', 'switch', 'old versions', 'copy', 'walk', 'phone', 'molen', 'minimal', 'full', 'set', 'room', 'compare', 'for the show', 'production', 'status', 'candidate', 'archived'],
        updated: '2026-10-15'
    },
    {
        id: 'rig-patch-sheet-flags',
        category: 'Spaces & access',
        title: 'The patch sheet — where the addresses come from, and what its flags mean',
        summary: 'diiii.xyz/{space}/patch/{project} is the sheet handed to the light crew: every lamp with its universe and address, the fixture types, the power by circuit, and a Flags list that groups everything still open by what it needs from you. The steps row\'s "29 of 36 addressed · 7 to decide" is the same count.',
        body: [
            'Where the addresses come from. The project itself holds no addresses until a patch step has run; the light desk on the machine you are using does. So the sheet says, in one line under its title, which it is showing. "Addresses from the desk on this machine (36 of 36 lamps are on it), not from the document" means the desk\'s numbers are on the page. "The desk on this machine holds none of this project\'s fixtures: addresses are from the document" and "No desk on this tier: addresses are from the document only" mean it is showing what the project stored. The hosted site has no desk, so there the sheet always reads from the document. Check that line before you print.',
            'If the desk holds a lamp at one address and the document at another, the sheet shows the desk\'s and flags the lamp so someone chooses which is right. The sheet never moves an address by itself.',
            'The steps row. Under the bar on every rig page, beside the patch sheet step, it says how far the patch is: "29 of 36 addressed · 7 to decide" — 29 of the 36 lamps have an address, and 7 lamps have something a person must choose. Hover or tap the step for the causes in words. The step only counts as done when every lamp is addressed and none is left to decide.',
            'Flags, grouped by what to do:',
            { list: [
                'To decide — someone must choose before the rig is plugged in. Two lamps on the same channels, a lamp running past channel 512, two lamps with the same fixture number, a circuit carrying more than its limit, an address that differs between the desk and the document, a lamp whose type is not in the library, or more lamps placed than ordered. Each line says what to choose, for example move one to the next free address.',
                'Not addressed yet — no universe or address. Run the patch (the desk on this machine, or the show\'s patch plan). A lamp that has an address in the document but is not on the desk sits here too: patch it on the desk.',
                'Assumed — labelled, not confirmed. The channel list or the wattage is a stand-in taken from the closest documented equivalent. Nothing to decide, but verify it on the rental unit before the desk drives it.',
                'Owed by the rental house — the maker publishes no channel list, or the DMX mode is not known. Ask the rental house; the answer is theirs to give.',
                'Housekeeping — no circuit assigned. Assign circuits so the power table is complete.'
            ] },
            'The sheet prints to A4 with no colour: a flag is a word and a mark, so it survives a black-and-white printer. Patch CSV and Power CSV download the two tables. It is read from the project alone, so the link works for anyone who may open the space, with no desk needed; a private space still asks them to sign in.',
            'What it does not do: it does not check that the channel lists are right (the assumed ones are exactly that), and it makes no load or rigging calculation. The circuit check counts watts against a set limit and is a warning, not an electrician\'s sign-off.'
        ],
        tags: ['patch sheet', 'patch', 'address', 'universe', 'dmx', 'flags', 'to decide', 'assumed', 'owed', 'rental house', 'housekeeping', 'circuit', 'power', 'desk', 'document', 'crew', 'light engineer', 'print', 'csv', 'steps', 'rig'],
        updated: '2026-09-30'
    },
    {
        id: 'rig-ground-versions',
        category: 'Spaces & access',
        title: 'Ground versions — moving heads on the floor, and the scenes made for them',
        summary: 'Two versions of the MOLEN hall rig follow one rule: nothing that moves hangs in the air. Fixed lamps go on the truss, moving heads stand on the ground, lasers and effects wait for sign-off. They are built and tested but not yet loaded into the space, and their scenes have not been seen on a screen.',
        body: [
            'Status, said first: the two ground versions, "minimal-ground" and "full-ground", and their scenes are prepared in the repository and loaded in the "molen" space on the owner\u2019s own install only \u2014 not on the dev site and not live. On that install the room first read too dark, because the moving heads lit nothing on the surfaces they hit; eight of them are now the room\u2019s real lights and the others\u2019 light is baked for one scene, so the other scenes are still dimmer than they will be. Nothing has been checked on a desk, and the scenes are drawn from geometry, so brightness and how the beams read in haze are still guesses until someone looks on the real screen.',
            'The rule, from the organizer: no moving heads on the air truss. Fixed lamps (the ones that do not move) hang on the truss from the cut, as in the other versions. Moving heads stand on the ground, on floors picked from the hall model: behind the press and at the bases of the nave columns. Two lasers sit fixed on the top of the truss, because a laser on the floor could not stay three metres above the crowd. The second version adds the effects (CO₂, cold spark, smoke, haze), all on the floor.',
            'The check behind it. A rig file that says it follows the rule is held to it by an automatic test, and a future version is held to it the day it says so. The test fails if any moving head\'s mounting is more than 0.6 m off the floor, if any beam in the dance zone is lower than 2.5 m, or if any laser beam is closer than 3 m over a floor people can stand on. It checks every look and the resting pose, and it was seen to fail on deliberately bad versions. This is a planning check on the model, not a safety certificate.',
            'What the rule does not say. Nothing here claims safety compliance. Lasers are Class 4 and need a certified laser safety officer before they are ever switched on. Every laser stays at level 0 in every scene unless a scene is marked as needing that sign-off, and the one optional laser scene is in neither loop. Effects (CO₂, spark, haze) need their operator\'s sign-off and their distances to the crowd are not validated. Rigging and load are not calculated.',
            'The scenes. The owner\'s mood: the underground rave, not the commercial one. Darkness and haze, cold white and deep red only, blinders, the DJ in silhouette, the structure revealed in pieces. No rainbow, no colour chase, no effect as decoration. The minimal ground version has 9 scenes and the full one 11. Eight are shared:',
            { list: [
                'Blackout + one shaft — black, one thin white shaft straight up from behind the press into the roof, the DJ a silhouette cut out of it.',
                'Columns from below — the column faces glow cold white from their feet and fade to black before the roof.',
                'Roof reveal — the space-frame roof appears in pieces, still, no sweep.',
                'Slow fan — the beams lean slowly out toward the side walls and the booth beams open into a fan; nothing flashes.',
                'Cross beams — beams from both walls cross high over the dance floor, above head height, like a lattice in the haze.',
                'Red room — deep red only and low, the DJ a dark shape against the red press, the roof black.',
                'White cathedral — the whole nave in cold white, every column beam straight up, the DJ a silhouette against the lit press.',
                'Blinder hit — one hard white hit on the front of the floor, cut in from black and cut back to black.'
            ] },
            'Both versions also carry an optional ninth scene, not in the loop: Laser into the roof — red laser lines into the roof frame, off unless the laser sign-off exists. The full version adds two effect scenes: Haze wall (haze from behind the DJ, all seven booth beams straight up in a row) and Spark hit (a narrow white fan back-lights one burst of cold sparks in the pit, then black). Haze and sparks are not drawn in the room.',
            'The loop. Each version has a show loop that plays its scenes in that order, each with a slow crossfade in and a hold: about 79 seconds for the minimal ground version and 81 for the full one, starting on the one shaft and ending on the blinder hit (the full loop ends on the spark hit). The loop uses the show\'s normal cue list, so GO and blackout work as for any show, and the desk\'s output stays off until you switch it on.',
            'Flashing. The only flash is the blinder hit, once per loop, made by the cue cutting it in and out. A test caps flashes at three per second, the common guideline for photosensitive viewers. That is a guideline, not a legal clearance.',
            'Still owed: a look on the real surface (the owner\'s screen and the desk) and tuning after it, the laser safety officer\'s sign-off, effect distances agreed with the effects operator, a per-scene speed setting and a capped strobe rate.'
        ],
        tags: ['rig', 'ground', 'moving heads', 'movers', 'truss', 'laser', 'effects', 'co2', 'haze', 'spark', 'policy', 'safety', 'sign-off', 'scenes', 'loop', 'underground', 'molen', 'minimal', 'full', 'cold white', 'deep red', 'blinder', 'versions'],
        updated: '2026-09-30'
    },
    {
        id: 'studio-edit-a-scene',
        category: 'Studio',
        title: 'Editing a scene in the Studio',
        summary: 'In a show project the Scenes window edits each scene: its parts, colours, levels, motion, heads, fade and hold. Play puts it on the desk.',
        body: [
            'A scene is a look and its cue. Open the Scenes window in the Studio (bottom left), press Edit on a scene, and its editor opens under it.',
            {
                list: [
                    'Parts: one row per part of the project, with a colour (hex and a swatch) and a level from 0 to 1. “off” leaves the part out of the scene.',
                    'Motion: the effect, its bpm, depth, how it fans across the rig and which lamp kinds move. Glitch is not allowed, sparkle runs only at 20 bpm and every other effect stops at 132 bpm, so no lamp flashes more than 3 times a second. The line under the fields says what the scene will do.',
                    'Heads: the pattern of the moving heads, its period, pan, tilt and spread. Sweep and cross only pan, so a head that rests pointing straight up shows nothing; the editor warns.',
                    'Cue: the fade and the hold, in seconds. Title, intent and act are text fields.',
                    'Play: the desk’s GO on this scene.',
                    'New scene, Duplicate, Delete and the arrows (the order of the cue list) are in the window’s buttons.'
                ]
            },
            'Every change is saved through the Studio’s normal path, so it can be undone from the history, and the room and the desk pick it up the way they pick up a scene built by a script.'
        ],
        tags: ['studio', 'scene', 'scenes', 'light', 'cue', 'motion', 'heads', 'edit'],
        updated: '2026-10-15'
    },
    {
        id: 'editions',
        category: 'For developers',
        title: 'Editions: sell a 3D file in numbered copies',
        summary: 'A buyer pays on MoonPay\'s page and gets their own numbered GLB to keep. No account here. An admin sets up what is for sale.',
        body: [
            'An edition is one GLB sold in a fixed number of copies. The buyer opens a receipt page with the price and one button, Go to payment, pays on MoonPay\'s page and comes back to the receipt, which then says for example “Test Cube, 3 of 50” and has a Download the file button. The number is written inside the file. Copy my receipt link gives the address that opens the same copy again on any device, so it should be saved and kept private.',
            'MoonPay\'s page decides how the buyer can pay. Payment by card is there only if your MoonPay account has it switched on.',
            'Before the first sale, make a pay link at MoonPay Commerce: a fixed price in USDC, the same price as the edition, paid out in USDC, with its redirect switched on. The server also needs the MoonPay Commerce keys; without them it answers that editions are off. With them it reads the pay link when you put an edition on sale, and refuses with the reason when something does not fit or MoonPay does not answer.',
            'An admin puts an edition on sale with PUT /api/admin/editions/ followed by a short id: title, price, how many copies, the pay link id, a GLB already uploaded to a project, and if you like a contact: an email or an https address that the buyer\'s page links to when something went wrong. The server keeps its own private copy. Delete the original from the project afterwards, or anyone who can open that project can take it without paying. After the first sale the file and the number of copies no longer change.',
            'The server checks open orders at MoonPay by itself, so a paid copy gets its number also when the buyer closes the page and never comes back. Nothing is reserved while someone is paying. If two people pay for the last copy, the second one is told it is sold out. MoonPay takes its fee out of the payment, so an order counts as paid when at least 95 % of the price arrived; less than that waits for you.',
            'GET /api/admin/editions lists under toHandle the orders that wait for a person: sold out, or a payment that did not match. End each one once. POST /api/admin/editions/orders/, then the order number and /accept, gives the buyer the next copy. The same address with /refunded and a short note closes it, and the buyer\'s page says Refunded. That sends no money: refund by hand at MoonPay first.'
        ],
        tags: ['edition', 'editions', 'sell', 'shop', 'buy', 'card', 'moonpay', 'glb', 'download', 'receipt', 'refund'],
        updated: '2026-12-23'
    },
    {
        id: 'connect-your-assistant',
        category: 'For developers',
        title: 'Connect your assistant',
        summary: 'Any assistant can read what di.iiii shows the public by its address; a key lets it read at your level. The steps are at /ai/setup.',
        body: [
            'An assistant on the web (Claude, ChatGPT, duck.ai, Gemini) can read di.iiii if you give it an address: https://diiii.xyz/llms.txt is the map, and https://diiii.xyz/ai/context is what di.iiii is and the words it uses, in one page. Without a key it reads only what anyone can.',
            'di.iiii keeps that context at six levels: public, registered, partner, crew, core and owner. The server reads your level from your key, and you can ask for a lower one but never a higher one. A key comes from signing in from a terminal once (di login, which needs a di newer than 0.4.3; the released 0.4.3 answers “no such command: login”).',
            'An assistant on your own machine that speaks MCP, such as Claude Code, can use di.iiii as tools: claude mcp add di -- di mcp. One of the tools, di_context, reads the context at your level.',
            'Every step, with the lines to copy, is on the page /ai/setup, and the same words for an assistant are at /ai/setup.md.'
        ],
        tags: ['ai', 'assistant', 'claude', 'chatgpt', 'duck.ai', 'mcp', 'context', 'levels', 'setup', 'llms.txt'],
        updated: '2026-11-10'
    }
]

// Headline subset. The landing page rendered these as 18 cards until 2026-09-23,
// when the grid was cut for one "Open the Wiki" link ("no flood"). Nothing renders
// the list now; it stays because `docs:wiki:check` and the wiki tests still read it.
// Retire it together with those checks, in its own change.
export const WIKI_HIGHLIGHT_IDS = ['scan-a-place', 'glossary', 'your-space-your-word', 'lights-on-a-place', 'picture-operators-and-the-desk', 'tools-room', 'following-a-space', 'guests-in-the-room', 'build-zones', 'raw-windows-travel-with-the-canvas', 'br-id-ge', 'di-cli-local', 'joining-a-space', 'guest-and-sandbox-modes', 'free-spaces', 'publishing', 'invite-links', 'admin-manage', 'github-sync']

export const WIKI_HIGHLIGHTS = WIKI_HIGHLIGHT_IDS
    .map((id) => WIKI_ARTICLES.find((article) => article.id === id))
    .filter(Boolean)
