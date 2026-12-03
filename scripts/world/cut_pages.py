#!/usr/bin/env python3
"""Cut the room's slide pages into their photos, once, for the start walk (owner N8345/N8350/N8358, 12-03:
"u using the raw but u can manipulate fully"). The works are slides: photos and words on white paper.
The start walk shows each photo on its own, cropped from its page, so this finds where the photos are.

    python3 scripts/world/cut_pages.py [--base http://diiii.localhost/serverXR] [--project main-dii-project]
        [--words words.json]

Writes src/world/pageCuts.json: { assetId: [[x0, y0, x1, y1], ...] } in parts of the page (0..1), one
entry per image page of the room, in walk order. A page added later has no entry and is shown whole
until this runs again. --words also writes what tesseract reads outside the photos, for the person
who checks src/world/startWorks.json (titles are checked by eye there, never taken from OCR alone).

How a photo is found: the page is cut in 4 px cells; a cell is paper when 3/4 of it is white. Cells of
one kind that touch form regions (the same rule as src/world/darkPages.js). A big non-paper region with
little white and with texture or colour is a photo; an L- or T-shaped region is cut where its coverage
jumps; a box is cut again along a straight line on which most pixels change sharply (two photos laid
edge to edge). A box with only a handful of colours is a logo, not a photo. Needs numpy, Pillow and,
for --words, tesseract.
"""
import argparse, io, json, os, re, subprocess, sys, tempfile, urllib.request
from collections import deque
import numpy as np
from PIL import Image, ImageDraw

CELL = 4
BAND = 6
# Pages the seam tests read wrong, cut by hand: photo boxes in page pixels (1500 x 1500), each seam
# found as the row or column of largest change and checked by eye on a zoomed crop (12-03, second review).
EDGE = 3
HAND = {
    '6e3b462dc7cb81aed965087f3d8eb1a4dcf39857bb2518d3afc2802e52ac0e3b': [[0, 0, 748, 441], [0, 441, 748, 1500], [748, 0, 1144, 1500], [1145, 0, 1500, 1500]],  # di.ex: no_map
    '6aeda3fc4e9471b490afaa10afcee65b6ade25907163c3f43e7f5811e3395d4f': [[0, 0, 1500, 691], [0, 695, 749, 1500], [750, 695, 1500, 1500]],  # echo/4, two photos side by side below
    '33a060eeebf038d47779ed69cb261db8ae4eb0c41650f1fa179a7bf99e815583': [[0, 242, 1500, 1500]],  # echo/4, one photo across a dark pillar (the seam test splits it)
    '0968325f0e4044c826b99ac3c04b5e59a49195919fd0f9d61c703fdbd0346daa': [[1036, 0, 1396, 310], [1036, 310, 1396, 676], [1036, 677, 1396, 1030], [1036, 1068, 1396, 1411]],  # Yokozo: crowd and figure were one tile
    'fe87c525ef3573f4b9d466a877f5d1af19afe8061783c2ea9089da196067679a': [[6, 254, 1034, 1244], [1178, 254, 1500, 1244]],  # Yokozo: the shelf photo was cut in two and its left part missed
    '315560de08d1e50762f027244b334968be9a901cb05220c6718df92534078e1a': [[225, 0, 746, 606], [746, 0, 1270, 606], [225, 607, 680, 1034], [682, 607, 1270, 1034], [230, 1152, 574, 1500], [574, 1152, 920, 1500], [920, 1152, 1274, 1500]],  # Yokozo: the seam is at 606, not 588; the middle row is two photos
    '3d654f5422ea04acd54d742bb0cd58ce818351d6c583db2cf645c92dcfba6f50': [[2, 2, 505, 463], [2, 465, 505, 1151], [507, 2, 1498, 1151]],  # bisetka v:2: two reflections beside the main photo
    'b4eb575e49bb61b2c93bd89443ef211cd12ff309fc89143ff4865e2607b8c862': [[314, 2, 1187, 604], [314, 608, 519, 917], [521, 608, 980, 917], [982, 608, 1187, 917], [314, 919, 1187, 1497]],  # bisetka v:2: three photos above the house
    '516ecb3498b423ff6f06e574f009b491978eb778928a4129362350b4097dca2b': [[2, 549, 643, 948], [647, 676, 817, 808], [819, 551, 1498, 948]],  # game_changers: the whole poster; webcam (without its black panel) and panel apart (the cyan square is not a photo)
    '31f14fb09ddd3ae1ea00cd69e95de1a8dcd0bb8425bf7fae9f16a89dd375d28b': [[2, 2, 629, 657], [631, 2, 1498, 657], [2, 661, 505, 1498], [507, 661, 1011, 1498], [1013, 661, 1498, 1498]],  # hosq.co: two photos above three
    '2a5489ba8b30adb0b20249f5c981732565a3a9f4fb641804fac22267ea4f40dd': [[341, 349, 1159, 1149]],  # hosq.co: one shelf photo, the cut kept only its lower half
    '14e36525d1f38227ec2e71be759c1c77abd55cdeacfe2544e32ecb67c942af08': [[468, 2, 1033, 849], [468, 851, 1033, 1166], [468, 1170, 1032, 1498]],  # hayfilm: the DJ and the red stage were one tile
    '61b6479f59f21af33da0a8f7464820aaec1bbd7e5cb8566fb94d70d894036bcb': [[2, 543, 538, 957], [542, 544, 956, 957]],  # easy: the right photo's dark foot was cut off
    'b859c7888efba85a729ecb7ea2bd12d7327bab030ddcdf16a096827bb812fdbe': [[2, 2, 870, 627], [2, 629, 870, 1498], [874, 2, 1498, 1498]],  # bisetka: the tent photo ends at 628, the rail is not a seam
    '206b062e819c05741f625d5b0be666dca5bb9c280b2cfbe587ab77cd0fc9025f': [[2, 2, 1498, 737], [2, 739, 1498, 1497]],  # alter ego: the projection and the flare photo apart
    '485c8301c965ab208b66d089e1d73fafee112e5a2e94ea640ccb199f877c5c2c': [[2, 2, 1498, 498], [2, 502, 1498, 999], [2, 1001, 1498, 1498]],  # Cascade club: the bar and the dancers apart
    'aa1d0fcfbb10e4b1cbd58d3185b276949b084339d265c6c9c3d4ac3e22799de2': [[2, 2, 750, 1498], [752, 2, 1498, 1498]],  # immersion: the glass cube and the red room apart
    '50120bae2e443852d48c55bfe119046821bf9c61e5a840f66acc7f2717d8e3b1': [[2, 2, 1498, 562], [2, 930, 1498, 1498]],  # dimensions:004: the columns are one photo, not three
    'c737622096057d273f1e1c492af1afa80b93aa0dd32ca728e3270672bf146d03': [[2, 2, 1498, 1084], [108, 1208, 1428, 1498]],  # immersion: the face-tracking strip is one screenshot
}
def regions(a):
    h, w, _ = a.shape
    ch, cw = h // CELL, w // CELL
    a = a[: ch * CELL, : cw * CELL].astype(np.int16)
    hi, lo = a.max(2), a.min(2)
    paperpx = (lo > 200) & ((hi - lo) < 30)
    cells = lambda m: m.reshape(ch, CELL, cw, CELL).mean((1, 3))
    pshare = cells(paperpx.astype(np.float32))
    lum = cells(((hi + lo) / 2).astype(np.float32))
    chroma = cells((hi - lo).astype(np.float32))
    paper = pshare >= 0.75
    label = -np.ones((ch, cw), np.int32)
    out = []
    for y0 in range(ch):
        for x0 in range(cw):
            if label[y0, x0] >= 0 or paper[y0, x0]:
                continue
            q = deque([(y0, x0)]); label[y0, x0] = len(out); pts = []
            while q:
                y, x = q.popleft(); pts.append((y, x))
                for yy, xx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                    if 0 <= yy < ch and 0 <= xx < cw and label[yy, xx] < 0 and not paper[yy, xx]:
                        label[yy, xx] = len(out); q.append((yy, xx))
            ys, xs = np.array(pts).T
            out.append(dict(pts=(ys, xs), area=len(pts), y0=ys.min(), y1=ys.max() + 1, x0=xs.min(), x1=xs.max() + 1,
                            white=pshare[ys, xs].mean(), std=lum[ys, xs].std(), mean=lum[ys, xs].mean(),
                            chroma=chroma[ys, xs].mean()))
    return out, ch, cw


def seams(a, box, axis):
    """Cut a box where two photos meet. Two tests, either one is a seam: a line on which most pixels
    change sharply (photos laid edge to edge), or a line where the colour of a 6 px band on one side
    differs from the band on the other side along 4/5 of the line (two photos of different light)."""
    x0, y0, x1, y1 = box
    g = a[y0:y1, x0:x1].astype(np.int16)
    if axis == 1:
        g = g.transpose(1, 0, 2)  # the lines tested are always the columns of g
    n = g.shape[1]
    sharp = (np.abs(np.diff(g, axis=1)).max(2) > 24).mean(0)
    c = np.cumsum(np.pad(g.astype(np.float32), ((0, 0), (1, 0), (0, 0))), axis=1)
    band = np.zeros(n)
    for i in range(BAND, n - BAND):
        left = (c[:, i] - c[:, i - BAND]) / BAND
        right = (c[:, i + BAND] - c[:, i]) / BAND
        band[i] = (np.abs(left - right).max(1) > 28).mean()
    cuts = []
    for i in range(n - 1):
        if not 0.15 * n < i < 0.85 * n or any(abs(i + 1 - k) <= 0.15 * n for k in cuts):
            continue
        if sharp[i] >= 0.55:
            cuts.append(i + 1)
        elif band[i] >= 0.8 and band[i] == band[max(0, i - 8):i + 9].max():
            cuts.append(i)
    return sorted(cuts)


def trim(a, b):
    """Pull a box's edges in past any slide paper caught at its border (at most 3 % a side), then 2 px
    more, so no white hairline of the page shows around a photo."""
    lo, hi = a.min(2).astype(np.int16), a.max(2).astype(np.int16)
    paper = (lo > 200) & ((hi - lo) < 30)
    x0, y0, x1, y1 = b
    limx, limy = max(2, int(0.03 * (x1 - x0))), max(2, int(0.03 * (y1 - y0)))
    for _ in range(limy):
        if paper[y0, x0:x1].mean() > 0.3: y0 += 1
        if paper[y1 - 1, x0:x1].mean() > 0.3: y1 -= 1
    for _ in range(limx):
        if paper[y0:y1, x0].mean() > 0.3: x0 += 1
        if paper[y0:y1, x1 - 1].mean() > 0.3: x1 -= 1
    return [x0 + 2, y0 + 2, x1 - 2, y1 - 2]


def flat(a, box):
    """A logo or a coloured square, not a photo: only a handful of colours."""
    x0, y0, x1, y1 = box
    q = (a[y0:y1:3, x0:x1:3] // 32).reshape(-1, 3)
    return len(np.unique(q, axis=0)) < 8


def rects(m, b):
    """An L- or T-shaped region is several photos: cut it where its row or column coverage jumps."""
    x0, y0, x1, y1 = b
    sub = m[y0:y1, x0:x1]
    if sub.size == 0 or sub.mean() > 0.9:
        return [b] if sub.size and sub.mean() > 0.5 else []
    for axis in (0, 1):
        cov = sub.mean(1 - axis)  # axis 0: per row
        full = cov > 0.9
        for i in range(1, len(cov)):
            if full[i] != full[i - 1] and abs(cov[i] - cov[i - 1]) > 0.25:
                if axis == 0: parts = [(x0, y0, x1, y0 + i), (x0, y0 + i, x1, y1)]
                else: parts = [(x0, y0, x0 + i, y1), (x0 + i, y0, x1, y1)]
                out = []
                for p in parts:
                    pm = m[p[1]:p[3], p[0]:p[2]]
                    if not pm.any(): continue
                    ys, xs = np.nonzero(pm)
                    out += rects(m, (p[0] + xs.min(), p[1] + ys.min(), p[0] + xs.max() + 1, p[1] + ys.max() + 1))
                return out
    return [b] if sub.mean() > 0.6 else []


def photos(im):
    a = np.asarray(im); H, W = a.shape[:2]
    regs, ch, cw = regions(a)
    boxes = []
    for r in regs:
        if r['area'] < 400 or r['white'] >= 0.15:
            continue
        if not (r['std'] > 12 or r['chroma'] > 25):
            continue
        m = np.zeros((ch, cw), bool); m[r['pts']] = True
        parts = [[x * CELL for x in b] for b in rects(m, (r['x0'], r['y0'], r['x1'], r['y1']))]
        for axis in (0, 1):
            nxt = []
            for b in parts:
                cs = seams(a, b, axis)
                edges = [b[axis] ] + [b[axis] + c for c in cs] + [b[axis + 2]]
                for s, e in zip(edges, edges[1:]):
                    nb = list(b); nb[axis] = s; nb[axis + 2] = e; nxt.append(nb)
            parts = nxt
        for b in parts:
            if (b[2] - b[0]) >= 0.12 * W and (b[3] - b[1]) >= 0.12 * H and not flat(a, b):
                boxes.append(trim(a, b))
    return boxes, (W, H)


def words(im, boxes):
    im = im.copy(); d = ImageDraw.Draw(im)
    for b in boxes:
        d.rectangle([b[0] - 6, b[1] - 6, b[2] + 6, b[3] + 6], fill=(255, 255, 255))
    a = np.asarray(im).astype(np.int16)
    lo, hi = a.min(2), a.max(2)
    ink = ~((lo > 200) & ((hi - lo) < 30))  # text of any colour, cyan headings too
    with tempfile.NamedTemporaryFile(suffix='.png') as f:
        Image.fromarray(np.where(ink, 0, 255).astype(np.uint8)).save(f.name)
        r = subprocess.run(['tesseract', f.name, '-', '--psm', '11', 'tsv'], capture_output=True, text=True, check=True)
    lines = {}
    for row in r.stdout.splitlines()[1:]:
        f = row.split('\t')
        if len(f) < 12 or not f[11].strip() or float(f[10]) < 55:
            continue
        x, y, w, h = map(int, f[6:10])
        L = lines.setdefault((f[2], f[3], f[4]), dict(words=[], x=x, y=y, h=0))
        L['words'].append(f[11]); L['h'] = max(L['h'], h)
    return [{'text': ' '.join(L['words']), 'h': L['h']} for L in sorted(lines.values(), key=lambda L: (L['y'], L['x']))]


def get(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='http://diiii.localhost/serverXR')
    ap.add_argument('--project', default='main-dii-project')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'world', 'pageCuts.json'))
    ap.add_argument('--words')
    args = ap.parse_args()
    doc = json.loads(get(f'{args.base}/api/projects/{args.project}/document'))
    doc = doc.get('document', doc)
    names = {a['id']: a.get('name', '') for a in doc.get('assets', [])}
    number = lambda n: int(m.group(1)) if (m := re.search(r'(\d+)', n or '')) else 10 ** 9
    pages = [e['components']['media']['assetId'] for e in doc.get('entities', [])
             if e.get('type') == 'image' and e.get('components', {}).get('media', {}).get('assetId') in names]
    pages = sorted(dict.fromkeys(pages), key=lambda i: number(names[i]))  # walk order, as worldFromDocument
    cuts, said = {}, {}
    for n, asset in enumerate(pages, 1):
        im = Image.open(io.BytesIO(get(f'{args.base}/api/projects/{args.project}/assets/{asset}'))).convert('RGB')
        if asset in HAND:
            a, (W, H) = np.asarray(im), im.size
            boxes = [trim(a, b) for b in HAND[asset]]
        else:
            boxes, (W, H) = photos(im)
        # 3 page px in from every side: a gutter's light hairline never shows along a tile's edge
        boxes = [[b[0] + EDGE, b[1] + EDGE, b[2] - EDGE, b[3] - EDGE] for b in boxes]
        cuts[asset] = [[round(b[0] / W, 4), round(b[1] / H, 4), round(b[2] / W, 4), round(b[3] / H, 4)] for b in boxes]
        if args.words:
            said[asset] = {'page': n, 'name': names[asset], 'words': words(im, boxes)}
        print(f'page {n:2d} {names[asset]:>9}: {len(boxes)} photos', file=sys.stderr)
    with open(args.out, 'w') as f:
        f.write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in cuts.items()) + '\n}\n')
    if args.words:
        json.dump(said, open(args.words, 'w'), indent=1, ensure_ascii=False)
    print(f'{len(pages)} pages, {sum(map(len, cuts.values()))} photos -> {args.out}', file=sys.stderr)


if __name__ == '__main__':
    main()
