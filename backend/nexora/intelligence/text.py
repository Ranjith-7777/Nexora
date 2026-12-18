from hashlib import sha256


def product_text(view: dict) -> str:
    attributes = ", ".join(
        f"{key.replace('_', ' ')}: {value}"
        for key, value in sorted(view["attributes"].items())
    )
    provenance = (
        "Synthetic catalogue product; manufacturer is fictional."
        if view["synthetic"]
        else ""
    )
    metadata = " ".join(
        value for value in (view.get("manufacturer"), view.get("model_name")) if value
    )
    return f"{view['name']}. {view['category'].replace('-', ' ')}. {view['description']} {metadata} {attributes}. {provenance}".strip()


def text_hash(text: str) -> str:
    return sha256(text.encode("utf-8")).hexdigest()
