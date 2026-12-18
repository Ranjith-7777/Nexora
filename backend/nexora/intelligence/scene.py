from threading import Lock

from nexora.intelligence.images import dominant_colour
from nexora.intelligence.model import IntelligenceUnavailable

DETECTOR_CATEGORIES = {
    "chair": "chairs",
    "couch": "sofas",
    "bed": "beds",
    "dining table": "tables",
    "tv": "monitors",
    "keyboard": "peripherals",
    "mouse": "peripherals",
}


class SceneDetector:
    def __init__(self, settings):
        self.settings = settings
        self.model = None
        self.lock = Lock()
        self.failed = False

    def detect(self, image):
        with self.lock:
            if not self.settings.intelligence_enabled or self.failed:
                raise IntelligenceUnavailable("Scene detector unavailable")
            try:
                import torch
                from torchvision.models.detection import (
                    SSDLite320_MobileNet_V3_Large_Weights,
                    ssdlite320_mobilenet_v3_large,
                )

                if self.model is None:
                    torch.set_num_threads(self.settings.inference_threads)
                    torch.hub.set_dir(
                        str(self.settings.intelligence_cache.resolve() / "torch")
                    )
                    weights = SSDLite320_MobileNet_V3_Large_Weights.COCO_V1
                    self.labels = weights.meta["categories"]
                    self.transform = weights.transforms()
                    self.model = (
                        ssdlite320_mobilenet_v3_large(weights=weights)
                        .eval()
                        .to(self.settings.inference_device)
                    )
                with torch.inference_mode():
                    output = self.model(
                        [self.transform(image).to(self.settings.inference_device)]
                    )[0]
                results = []
                for box, label, score in zip(
                    output["boxes"], output["labels"], output["scores"], strict=True
                ):
                    name = self.labels[int(label)]
                    if name not in DETECTOR_CATEGORIES or float(score) < 0.35:
                        continue
                    x1, y1, x2, y2 = [float(value) for value in box]
                    bounding = [
                        max(0, x1 / image.width),
                        max(0, y1 / image.height),
                        min(1, x2 / image.width),
                        min(1, y2 / image.height),
                    ]
                    if bounding[2] <= bounding[0] or bounding[3] <= bounding[1]:
                        continue
                    crop = crop_image(image, bounding)
                    results.append(
                        {
                            "label": name,
                            "category": DETECTOR_CATEGORIES[name],
                            "box": bounding,
                            "confidence": round(float(score), 4),
                            "colour_estimate": dominant_colour(crop),
                        }
                    )
                    if len(results) == 12:
                        break
                return results
            except Exception as error:
                self.failed = True
                raise IntelligenceUnavailable("Scene detection failed") from error


def crop_image(image, box):
    if len(box) != 4 or not (0 <= box[0] < box[2] <= 1 and 0 <= box[1] < box[3] <= 1):
        raise ValueError("Crop must be a normalized nonempty bounding box")
    return image.crop(
        (
            int(box[0] * image.width),
            int(box[1] * image.height),
            max(int(box[0] * image.width) + 1, int(box[2] * image.width)),
            max(int(box[1] * image.height) + 1, int(box[3] * image.height)),
        )
    )
