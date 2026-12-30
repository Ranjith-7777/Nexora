from nexora.catalog.specifications import CATEGORIES

# One picture for every demo product, made by `frontend/tools/render-demo.mjs`.
RENDERS = {
    f"demo-{category}-{index:02}": f"renders/{category}-{index:02}.jpg"
    for category, spec in CATEGORIES.items()
    for index in range(1, 13 if spec.domain == "home" else 11)
}
