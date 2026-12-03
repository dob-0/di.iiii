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
    """Cut a box where two photos meet: a line on which most pixels change sharply."""
    x0, y0, x1, y1 = box
    g = a[y0:y1, x0:x1].astype(np.int16)
    if axis == 0:
        f = (np.abs(np.diff(g, axis=1)).max(2) > 24).mean(0); n = x1 - x0
    else:
        f = (np.abs(np.diff(g, axis=0)).max(2) > 24).mean(1); n = y1 - y0
    cuts = []
    for i in range(len(f)):
        if f[i] >= 0.55 and 0.15 * n < i < 0.85 * n and (not cuts or i - cuts[-1] > 0.15 * n):
            cuts.append(i + 1)
    return cuts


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
                boxes.append(b)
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
        boxes, (W, H) = photos(im)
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
