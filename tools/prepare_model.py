"""
Optional: prepare the on-device vision model for Wardrobe's style boards.

Without this, Wardrobe uses its built-in colour-and-texture descriptor. With it, style boards
understand silhouettes and "vibes" (old-money, streetwear, ethnic, ...) much better.

Runs once on YOUR computer (not in the browser, not on a server):

    python -m venv .venv && . .venv/bin/activate        # Windows: .venv\\Scripts\\activate
    pip install torch open_clip_torch onnx onnxruntime onnxscript
    python tools/prepare_model.py

It writes into public/models/:
    style-encoder.int8.onnx   image encoder only, int8 weights (about 12-25 MB depending on model)
    style-tags.json           text embeddings for the style labels below (lets a board say "feels like")
    manifest.json             tells the app what to load

Then `npm run build` and deploy. The model is downloaded by the browser the first time it's needed
and cached by the service worker. Photos still never leave the device: inference runs in WebAssembly.

Licences: MobileCLIP weights are released by Apple under their own licence; check it suits your use.
"""
import json
import pathlib
import sys

import torch
import open_clip
from onnxruntime.quantization import quantize_dynamic, QuantType

MODEL, PRETRAINED = "MobileCLIP-S1", "datacompdr"   # small and fast; "ViT-B-32"/"laion2b_s34b_b79k" also works (larger)
OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "models"

STYLE_TAGS = [
    "old money", "quiet luxury", "minimal", "streetwear", "smart casual", "business formal", "boho",
    "athleisure", "preppy", "vintage", "grunge", "Scandinavian", "Korean street style", "y2k",
    "indo-western", "ethnic Indian", "linen summer", "layered winter", "monochrome", "earth tones",
    "pastel", "bold colour", "tailored", "relaxed oversized", "workwear", "date night",
]


class ImageOnly(torch.nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, x):
        f = self.m.encode_image(x)
        return f / f.norm(dim=-1, keepdim=True)


# Zero-shot garment types: several phrasings per category, averaged (keys must match the app's categories).
CATEGORY_PROMPTS = {
    "TOP": ["a shirt", "a t-shirt", "a blouse", "a sweater", "a kurta top", "a polo shirt"],
    "BOTTOM": ["a pair of jeans", "trousers", "a skirt", "shorts", "chinos"],
    "DRESS": ["a dress", "a jumpsuit", "a saree", "a long gown"],
    "OUTERWEAR": ["a jacket", "a coat", "a blazer", "a raincoat", "a hoodie jacket"],
    "SHOES": ["a pair of shoes", "sneakers", "boots", "sandals", "loafers", "heels"],
    "ACCESSORY": ["a belt", "a watch", "sunglasses", "a scarf", "a cap"],
    "BAG": ["a handbag", "a backpack", "a tote bag"],
}


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    model, _, preprocess = open_clip.create_model_and_transforms(MODEL, pretrained=PRETRAINED)
    model.eval()
    size = model.visual.image_size
    size = size[0] if isinstance(size, (tuple, list)) else int(size)
    norm = next(t for t in preprocess.transforms if t.__class__.__name__ == "Normalize")

    fp32 = OUT / "style-encoder.fp32.onnx"
    torch.onnx.export(
        ImageOnly(model), torch.randn(1, 3, size, size), str(fp32),
        input_names=["pixels"], output_names=["embedding"], opset_version=17,
        dynamic_axes=None, do_constant_folding=True,
    )
    int8 = OUT / "style-encoder.int8.onnx"
    quantize_dynamic(str(fp32), str(int8), weight_type=QuantType.QInt8)
    fp32.unlink()

    tok = open_clip.get_tokenizer(MODEL)
    with torch.no_grad():
        t = model.encode_text(tok([f"a photo of a {s} outfit" for s in STYLE_TAGS]))
        t = t / t.norm(dim=-1, keepdim=True)
        cats = {}
        for key, names in CATEGORY_PROMPTS.items():
            c = model.encode_text(tok([f"a product photo of {n} on a plain background" for n in names]))
            c = c / c.norm(dim=-1, keepdim=True)
            c = c.mean(dim=0)
            cats[key] = [round(v, 5) for v in (c / c.norm()).tolist()]
    (OUT / "style-tags.json").write_text(json.dumps({
        "labels": STYLE_TAGS, "vectors": [[round(v, 5) for v in row] for row in t.tolist()], "categories": cats,
    }))

    manifest = {
        "id": f"clip-{MODEL.lower()}-int8",
        "file": int8.name,
        "input": size,
        "mean": [float(v) for v in norm.mean],
        "std": [float(v) for v in norm.std],
        "tags": "style-tags.json",
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2))
    print(f"Wrote {int8.name} ({int8.stat().st_size / 1e6:.1f} MB), style-tags.json, manifest.json to {OUT}")
    print("Existing board photos are re-read automatically the next time you open a board.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
