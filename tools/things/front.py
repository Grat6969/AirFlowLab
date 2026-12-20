"""Pictures straight from the front (+z), to see which way everything faces."""
import sys, json, struct; from build import *; from PIL import ImageDraw, ImageFont
def unpack(raw):
    n, m = struct.unpack('<II', raw[4:12]); b = np.frombuffer(raw[12:36], '<f4'); q = np.frombuffer(raw, '<u2', n * 3, 36).reshape(3, n).T; pos = b[:3] + q / 65535 * (b[3:] - b[:3]); c = np.frombuffer(raw, np.uint8, n * 4, 36 + 6 * n).reshape(4, n).T; idx = np.frombuffer(raw, '<u2' if n < 65536 else '<u4', m * 3, 36 + 10 * n).reshape(m, 3); return pos, c, idx
def shot(k):
    pos, c, idx = unpack((OUT / 'bin' / (k + '.bin')).read_bytes()); s = Shape(pos.astype(np.float32).copy(), c.copy(), idx.astype(np.int32).copy()); return thumb(s, az=0, el=6, px=110)
def sheet2(items, path, cols=19, px=94):
    f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 8); im = Image.new('RGB', (cols * px, -(-len(items) // cols) * (px + 10)), (38, 42, 52)); g = ImageDraw.Draw(im)
    with ProcessPoolExecutor(2) as ex: T = list(ex.map(shot, [i['key'] for i in items], chunksize=8))
    for i, (j, t) in enumerate(zip(items, T)):
        x, y = i % cols * px, i // cols * (px + 10); q = Image.fromarray(t).resize((px - 6, px - 6), Image.LANCZOS); im.paste(q, (x + 3, y + 1), q); g.text((x + 2, y + px - 5), f"{i} {j['name'][:17]}", fill=(225, 228, 235), font=f)
    im.save(path, quality=84)
if __name__ == '__main__':
    I = json.load(open(OUT / 'final.json')); G = sys.argv[1].split(','); L = [i for i in I if i['group'] in G]; n = int(sys.argv[2]) if len(sys.argv) > 2 else 247
    for k in range(0, len(L), n): sheet2(L[k:k + n], f'/tmp/look/front_{G[0]}_{k // n}.jpg'); print(f'/tmp/look/front_{G[0]}_{k // n}.jpg', len(L))
