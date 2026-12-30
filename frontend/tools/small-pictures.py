"""Make the small versions of the demo pictures that cards and lists show.

    pip install pillow
    python tools/small-pictures.py
"""

from pathlib import Path

from PIL import Image

DEMO = Path(__file__).parents[1] / "public/demo"
total = 0
for picture in sorted(DEMO.rglob("*.jpg")):
    target = DEMO / "small" / picture.relative_to(DEMO).with_suffix(".webp")
    target.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(picture) as image:
        image.thumbnail((440, 440), Image.Resampling.LANCZOS)
        image.save(target, quality=78, method=6)
    total += target.stat().st_size
print(f"{total // 1024} KB")
