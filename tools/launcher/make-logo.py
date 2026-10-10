"""Generate the Orchestra logo (PNG + multi-size ICO) procedurally. No external art assets."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "assets"
ASSETS.mkdir(exist_ok=True)

BG = (11, 14, 20)
RING = (125, 211, 252)      # accent cyan
NODE = (52, 211, 153)       # green (workers)
RESERVE = (248, 113, 113)   # red (Grok reserve)
CORE = (96, 165, 250)       # blue (orchestration core)


def draw(size: int) -> Image.Image:
    s = 8  # supersample
    W = size * s
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = W * 0.06
    # rounded dark tile
    d.rounded_rectangle([pad, pad, W - pad, W - pad], radius=W * 0.22, fill=BG)
    cx = cy = W / 2
    r_ring = W * 0.30
    # outer ring = message bus
    d.ellipse([cx - r_ring, cy - r_ring, cx + r_ring, cy + r_ring], outline=RING, width=int(W * 0.035))
    # spokes to agents
    import math
    nodes = []
    for i in range(5):
        a = -math.pi / 2 + i * 2 * math.pi / 5
        x, y = cx + r_ring * math.cos(a), cy + r_ring * math.sin(a)
        nodes.append((x, y, i))
        d.line([cx, cy, x, y], fill=RING, width=int(W * 0.022))
    # core
    rc = W * 0.11
    d.ellipse([cx - rc, cy - rc, cx + rc, cy + rc], fill=CORE)
    # agent nodes (one red = protected reserve)
    rn = W * 0.065
    for x, y, i in nodes:
        col = RESERVE if i == 3 else NODE
        d.ellipse([x - rn, y - rn, x + rn, y + rn], fill=col, outline=BG, width=int(W * 0.012))
    return img.resize((size, size), Image.LANCZOS)


png = draw(512)
png.save(ASSETS / "orchestra.png")
sizes = [16, 24, 32, 48, 64, 128, 256]
frames = [draw(s) for s in sizes]
frames[-1].save(ASSETS / "orchestra.ico", format="ICO", sizes=[(s, s) for s in sizes], append_images=frames[:-1])
(ROOT / "apps" / "web" / "public").mkdir(exist_ok=True)
draw(64).save(ROOT / "apps" / "web" / "public" / "orchestra.png")
print("wrote", ASSETS / "orchestra.png", ASSETS / "orchestra.ico")
