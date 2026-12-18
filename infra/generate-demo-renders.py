"""Render original geometric furniture illustrations for the synthetic catalogue."""

from math import cos, pi, sin
from pathlib import Path

from nexora.catalog.demo import demo_attributes
from nexora.catalog.specifications import CATEGORIES
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1] / "frontend/public/demo"
COLOURS = {
    "Sand": (193, 160, 116),
    "Olive": (111, 125, 72),
    "Charcoal": (64, 67, 70),
    "Natural": (204, 177, 140),
}


def boxes(category, attrs):
    w, d, h = (float(attrs[key]) for key in ("width_cm", "depth_cm", "height_cm"))
    w, d, h = (value / max(w, d, h) for value in (w, d, h))
    h = max(h, 0.018)
    colour = COLOURS[attrs["colour"]]
    ash = (165, 125, 82) if attrs["material"] != "Powder-coated steel" else (67, 67, 73)
    fabric = tuple(min(245, c + 22) for c in colour)
    parts = []

    def box(x, y, z, width, depth, height, tint=colour):
        parts.append((x, y, z, width, depth, height, tint))

    def legs(height, size):
        for x in (0.06, 0.94 - size):
            for y in (0.08, 0.92 - size):
                box(w * x, d * y, 0, size * w, size * d, height, ash)

    if category == "chairs":
        legs(0.48 * h, 0.105)
        box(0, 0, 0.48 * h, w, d, 0.10 * h, fabric)
        box(0, d * 0.82, 0.58 * h, w, 0.18 * d, 0.42 * h)
    elif category == "sofas":
        legs(0.13 * h, 0.07)
        box(0, 0, 0.13 * h, w, d, 0.34 * h)
        seats = int(attrs["seats"])
        for i in range(seats):
            box(
                w * (0.12 + 0.76 * i / seats),
                0,
                0.47 * h,
                0.74 * w / seats,
                d * 0.79,
                0.12 * h,
                fabric,
            )
        box(0, d * 0.8, 0.47 * h, w, 0.2 * d, 0.53 * h)
        box(0, 0, 0.47 * h, 0.11 * w, d, 0.29 * h)
        box(0.89 * w, 0, 0.47 * h, 0.11 * w, d, 0.29 * h)
    elif category == "tables":
        legs(0.88 * h, 0.095)
        if attrs.get("shape") == "Round":
            box(0, 0, 0.88 * h, w, d, 0.12 * h, tint=colour)
            parts[-1] = (*parts[-1], "round")
        else:
            box(0, 0, 0.88 * h, w, d, 0.12 * h)
    elif category == "beds":
        legs(0.12 * h, 0.065)
        box(0, 0, 0.12 * h, w, d, 0.21 * h)
        box(
            0.03 * w, 0.025 * d, 0.33 * h, 0.94 * w, 0.91 * d, 0.24 * h, (223, 218, 201)
        )
        box(0.04 * w, 0.02 * d, 0.56 * h, 0.92 * w, 0.63 * d, 0.06 * h, fabric)
        box(0, 0.93 * d, 0.15 * h, w, 0.07 * d, 0.85 * h)
        for x in (0.09, 0.55):
            box(x * w, 0.7 * d, 0.57 * h, 0.36 * w, 0.17 * d, 0.11 * h, (236, 230, 213))
    elif category in {"wardrobes", "shelves"}:
        box(0, 0, 0, 0.07 * w, d, h)
        box(0.93 * w, 0, 0, 0.07 * w, d, h)
        box(0.07 * w, 0.87 * d, 0, 0.86 * w, 0.13 * d, h, ash)
        if category == "wardrobes":
            for i in range(int(attrs["doors"])):
                doors = int(attrs["doors"])
                box(
                    w * (i / doors + 0.008),
                    -0.018 * d,
                    0,
                    w * (1 / doors - 0.014),
                    0.1 * d,
                    0.986 * h,
                )
                box(
                    w * (i / doors + 0.075),
                    -0.034 * d,
                    0.44 * h,
                    0.023 * w,
                    0.018 * d,
                    0.11 * h,
                    ash,
                )
        else:
            for i in range(5):
                box(0, 0, h * i * 0.237, w, d, h * 0.052)
    elif category == "rugs":
        box(0, 0, 0, w, d, h)
        for i in range(5):
            box(0, d * (i + 0.6) / 5, h, w, 0.042 * d, 0.003, fabric)
    elif category == "lighting":
        box(0.15 * w, 0.15 * d, 0, 0.7 * w, 0.7 * d, 0.065 * h, ash)
        box(0.46 * w, 0.46 * d, 0.065 * h, 0.08 * w, 0.08 * d, 0.65 * h, ash)
        box(0.04 * w, 0.04 * d, 0.68 * h, 0.92 * w, 0.92 * d, 0.32 * h, fabric)
        parts[-1] = (*parts[-1], "round")
    elif attrs["object_type"] == "Vase":
        for index, size in enumerate((0.53, 0.72, 0.84, 0.96, 0.88, 0.7, 0.47, 0.41)):
            box(
                (1 - size) * w / 2,
                (1 - size) * d / 2,
                index * h / 8,
                size * w,
                size * d,
                h / 8,
            )
            parts[-1] = (*parts[-1], "round")
    else:
        box(0, 0, 0, w, d, 0.24 * h)
        for x in (0, 0.93):
            box(x * w, 0, 0.24 * h, 0.07 * w, d, 0.58 * h)
        for y in (0, 0.91):
            box(0, y * d, 0.24 * h, w, 0.09 * d, 0.58 * h)
    return parts


def render(category, attrs, yaw, heldout):
    size = 420
    faces = []
    side = sin(yaw)
    front = cos(yaw)
    pitch = 0.50 if heldout else 0.37
    for x, y, z, w, d, h, tint, *shape in boxes(category, attrs):
        perimeter = (
            [
                (x + w * (1 + cos(i * pi / 12)) / 2, y + d * (1 + sin(i * pi / 12)) / 2)
                for i in range(24)
            ]
            if shape
            else [(x, y), (x + w, y), (x + w, y + d), (x, y + d)]
        )
        top = [(px, py, z + h) for px, py in perimeter]
        faces.append((top, tint, 1.13))
        for i, a in enumerate(perimeter):
            j = (i + 1) % len(perimeter)
            b = perimeter[j]
            if (b[1] - a[1]) * side - (b[0] - a[0]) * front > 0:
                continue
            faces.append(
                (
                    [(a[0], a[1], z), (b[0], b[1], z), top[j], top[i]],
                    tint,
                    0.75 + i % 4 * 0.055,
                )
            )

    def project(point):
        x, y, z = point
        return x * front - y * side, -pitch * (x * side + y * front) - z

    points = [project(point) for face, _, _ in faces for point in face]
    width = max(x for x, _ in points) - min(x for x, _ in points)
    height = max(y for _, y in points) - min(y for _, y in points)
    scale = 308 / max(width, height)
    left = min(x for x, _ in points)
    upper = min(y for _, y in points)
    frame = Image.new(
        "RGB", (size, size), (226, 232, 226) if heldout else (242, 236, 225)
    )
    shade = Image.new("L", frame.size, 0)
    draw = ImageDraw.Draw(shade)
    floor = round((size + height * scale) / 2)
    draw.ellipse((70, floor - 28, 350, floor + 18), fill=97)
    shadow = Image.new("RGB", frame.size, (75, 65, 57))
    frame = Image.composite(shadow, frame, shade.filter(ImageFilter.GaussianBlur(15)))
    draw = ImageDraw.Draw(frame)

    def depth(face):
        return sum(
            -point[0] * side - point[1] * front + point[2] * pitch for point in face
        ) / len(face)

    for face, tint, light in sorted(faces, key=lambda item: depth(item[0])):
        coords = [
            (
                round((u - left) * scale + (size - width * scale) / 2),
                round((v - upper) * scale + (size - height * scale) / 2),
            )
            for u, v in map(project, face)
        ]
        fill = tuple(round(min(255, channel * light)) for channel in tint)
        draw.polygon(coords, fill=fill)
    return frame


def main():
    (ROOT / "renders").mkdir(parents=True, exist_ok=True)
    (ROOT / "references").mkdir(parents=True, exist_ok=True)
    for category, spec in CATEGORIES.items():
        if spec.domain != "home":
            continue
        for i in range(1, 7):
            attrs = demo_attributes(category, i)
            if (category, i) != ("chairs", 1):
                render(category, attrs, 0.41 + i * 0.055, False).save(
                    ROOT / "renders" / f"{category}-{i:02}.jpg", quality=88
                )
            if i in {2, 5, 6}:
                render(category, attrs, -0.53 - 0.015 * i, True).save(
                    ROOT / "references" / f"{category}-{i:02}.jpg", quality=88
                )


if __name__ == "__main__":
    main()
