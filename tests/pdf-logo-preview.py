from PIL import Image, ImageChops
from pathlib import Path
src = Image.open("assets/energia-bt-inferior.jpg").convert("RGB")
width, height = src.size
symbol_end = int(height * 0.75)
wordmark_start = int(height * 0.77)
for name, top, bottom in [("symbol", 0, symbol_end), ("wordmark", wordmark_start, height)]:
    band = src.crop((0, top, width, bottom))
    diff = ImageChops.difference(band, Image.new("RGB", band.size, (255, 255, 255)))
    mask = diff.convert("L").point(lambda x: 255 if x > 20 else 0)
    box = mask.getbbox()
    if not box:
        raise RuntimeError(f"Cannot crop {name}")
    left, upper, right, lower = box
    cropped = band.crop((max(0, left-7), max(0, upper-7),
                         min(width, right+7), min(band.height, lower+7)))
    cropped.save(Path("/tmp") / f"ibt-logo-{name}.png")
