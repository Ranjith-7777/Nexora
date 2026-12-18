from dataclasses import dataclass
from hashlib import sha256
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from nexora.catalog.demo_media import RENDERS

FORMATS = {"JPEG", "PNG", "WEBP"}


class ImageRejected(ValueError):
    pass


def decode_image(
    data: bytes, byte_limit: int = 8_000_000, pixel_limit: int = 12_000_000
) -> Image.Image:
    if not data or len(data) > byte_limit:
        raise ImageRejected("Image is empty or exceeds the file-size limit")
    try:
        with Image.open(BytesIO(data)) as source:
            if source.format not in FORMATS or getattr(source, "n_frames", 1) != 1:
                raise ImageRejected("Choose a single JPEG, PNG or WebP image")
            if source.width * source.height > pixel_limit or max(source.size) > 6000:
                raise ImageRejected("Image dimensions exceed the limit")
            source.load()
            return ImageOps.exif_transpose(source).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise ImageRejected("Image could not be decoded") from error


def pixel_hash(image: Image.Image) -> str:
    return sha256(
        f"{image.width}x{image.height}:RGB".encode() + image.tobytes()
    ).hexdigest()


def encode_jpeg(image: Image.Image) -> bytes:
    buffer = BytesIO()
    image.save(buffer, "JPEG", quality=90)
    return buffer.getvalue()


@dataclass(frozen=True)
class ImageSource:
    image: Image.Image
    digest: str
    provenance: str


DEMO_ASSETS = {
    "/demo/chair.jpg": ("demo-chairs-01", "chair.jpg"),
    "/demo/gpu.jpg": ("demo-graphics-cards-01", "gpu.jpg"),
} | {f"/demo/{path}": (slug, path) for slug, path in RENDERS.items()}


def catalogue_image(
    product_slug: str, url: str, synthetic: bool, data: bytes | None, root: Path
):
    # Only reviewed binary uploads and explicitly mapped local illustrations are read.
    # Arbitrary URLs are never fetched by the backend.
    if data is not None:
        image = decode_image(data)
        return ImageSource(
            image, pixel_hash(image), "synthetic" if synthetic else "individual"
        )
    asset = DEMO_ASSETS.get(url)
    if asset and synthetic and product_slug == asset[0]:
        image = decode_image((root / asset[1]).read_bytes())
        return ImageSource(image, pixel_hash(image), "synthetic")
    return None


def dominant_colour(image: Image.Image) -> str:
    thumbnail = image.copy()
    thumbnail.thumbnail((64, 64))
    quantized = thumbnail.quantize(colors=5)
    _, index = max(quantized.getcolors())
    palette = quantized.getpalette()
    red, green, blue = palette[index * 3 : index * 3 + 3]
    return f"#{red:02x}{green:02x}{blue:02x}"
