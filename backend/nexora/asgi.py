"""Module-level ASGI application for hosts that import one, such as Vercel."""

from nexora.main import create_app

app = create_app()
