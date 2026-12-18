import gc
import os
from collections.abc import Sequence
from hashlib import file_digest
from importlib.metadata import version
from threading import Lock, Thread
from time import monotonic
from typing import Protocol

from PIL import Image

from nexora.core.config import Settings

DIMENSION = 512
PREPROCESS_VERSION = "rgb-exif-clip-eval-v1"
OPENAI_VIT_B32_SHA256 = (
    "40d365715913c9da98579312b702a82c18be219cc2a73407c4526f58eba950af"
)


class IntelligenceUnavailable(RuntimeError):
    pass


class Encoder(Protocol):
    @property
    def identity(self) -> str: ...
    def text(self, values: Sequence[str]) -> list[list[float]]: ...
    def images(self, values: Sequence[Image.Image]) -> list[list[float]]: ...


class OpenClipEncoder:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.lock = Lock()
        self.model = None
        self.error = False
        self.retry_after = 0.0
        self._identity = None

    def _load(self):
        if self.model is not None:
            return
        if not self.settings.intelligence_enabled:
            raise IntelligenceUnavailable("Intelligence is disabled")
        if self.error and monotonic() < self.retry_after:
            raise IntelligenceUnavailable(
                "Model initialization failed; retry after the cooldown"
            )
        try:
            os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
            import open_clip
            import torch

            torch.set_num_threads(self.settings.inference_threads)
            cache = self.settings.intelligence_cache.resolve()
            cache.mkdir(parents=True, exist_ok=True)
            if (
                cache / "ViT-B-32.pt"
            ).is_file() and self.settings.clip_checkpoint == "openai":
                os.environ.setdefault("HF_HUB_OFFLINE", "1")
            config = open_clip.get_pretrained_cfg(
                self.settings.clip_model, self.settings.clip_checkpoint
            )
            if not config:
                raise ValueError("Unknown OpenCLIP pretrained configuration")
            checkpoint = open_clip.download_pretrained(
                config, prefer_hf_hub=False, cache_dir=str(cache)
            )
            with open(checkpoint, "rb") as file:
                digest = file_digest(file, "sha256").hexdigest()
            # The original OpenAI artifact is a TorchScript archive. Permit
            # its trusted loader only for the published, verified checksum.
            trusted_openai_archive = (
                self.settings.clip_checkpoint == "openai"
                and self.settings.clip_model == "ViT-B-32-quickgelu"
                and digest == OPENAI_VIT_B32_SHA256
            )
            model, _, preprocess = open_clip.create_model_and_transforms(
                self.settings.clip_model,
                pretrained=checkpoint,
                device=self.settings.inference_device,
                precision="fp32",
                weights_only=not trusted_openai_archive,
                cache_dir=str(cache),
                image_mean=config.get("mean"),
                image_std=config.get("std"),
                image_interpolation=config.get("interpolation"),
                image_resize_mode=config.get("resize_mode"),
            )
            model.eval()
            for param in model.parameters():
                param.requires_grad_(False)
            tokenizer = open_clip.get_tokenizer(self.settings.clip_model)
            with torch.inference_mode():
                result = model.encode_text(
                    tokenizer(["catalogue"]).to(self.settings.inference_device)
                )
            if result.shape[-1] != DIMENSION:
                raise ValueError(f"Expected checkpoint dimension {DIMENSION}")
            self.torch, self.preprocess, self.tokenizer = torch, preprocess, tokenizer
            self._identity = f"{self.settings.clip_model}/{self.settings.clip_checkpoint}/{digest}/{version('open-clip-torch')}/{version('torchvision')}/{PREPROCESS_VERSION}"
            self.model = model
            self.error = False
            gc.collect()
        except Exception as error:
            self.error = True
            self.retry_after = monotonic() + 60
            raise IntelligenceUnavailable(
                "Embedding model could not be initialized"
            ) from error

    @property
    def identity(self) -> str:
        with self.lock:
            self._load()
            return self._identity

    def _encode(self, values, *, images: bool):
        with self.lock:
            self._load()
            if not values:
                return []
            try:
                with self.torch.inference_mode():
                    if images:
                        inputs = self.torch.stack(
                            [self.preprocess(image) for image in values]
                        )
                        features = self.model.encode_image(
                            inputs.to(self.settings.inference_device)
                        )
                    else:
                        features = self.model.encode_text(
                            self.tokenizer(list(values)).to(
                                self.settings.inference_device
                            )
                        )
                    normalized = self.torch.nn.functional.normalize(
                        features.float(), dim=-1
                    )
                    return normalized.cpu().tolist()
            except Exception as error:
                raise IntelligenceUnavailable("Embedding inference failed") from error

    def text(self, values: Sequence[str]) -> list[list[float]]:
        return self._encode(values, images=False)

    def images(self, values: Sequence[Image.Image]) -> list[list[float]]:
        return self._encode(values, images=True)

    def prewarm(self) -> None:
        if not self.settings.intelligence_enabled or self.model is not None:
            return

        def _warm():
            try:
                with self.lock:
                    self._load()
            except IntelligenceUnavailable:
                pass

        Thread(target=_warm, name="openclip-prewarm", daemon=True).start()

    def status(self):
        state = (
            "disabled"
            if not self.settings.intelligence_enabled
            else "failed"
            if self.error
            else "ready"
            if self.model is not None
            else "not_loaded"
        )
        return {
            "state": state,
            "model": self.settings.clip_model,
            "checkpoint": self.settings.clip_checkpoint,
            "identity": self._identity,
            "dimension": DIMENSION,
        }
