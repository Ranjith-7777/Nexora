from nexora.catalog.specifications import CATEGORIES

RENDERS = {
    f"demo-{category}-{index:02}": f"renders/{category}-{index:02}.jpg"
    for category, spec in CATEGORIES.items()
    if spec.domain == "home"
    for index in range(1, 7)
    if (category, index) != ("chairs", 1)
}
