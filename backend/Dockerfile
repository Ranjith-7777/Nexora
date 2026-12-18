FROM python:3.12-slim AS dependencies

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONPATH=/app

WORKDIR /app
COPY backend/pyproject.toml ./
RUN --mount=type=cache,target=/root/.cache/pip pip install --upgrade 'pip>=26.2' 'setuptools>=84.1.0' \
    && python -c "import subprocess, tomllib; config=tomllib.load(open('pyproject.toml','rb')); subprocess.check_call(['pip','install',*config['project']['dependencies']])" \
    && useradd --create-home nexora

FROM dependencies AS runtime
COPY backend/nexora ./nexora
COPY backend/alembic.ini ./
COPY backend/migrations ./migrations
COPY frontend/public/demo ./demo
COPY frontend/public/marketplace-cover.jpg ./marketplace-cover.jpg
ENV NEXORA_CATALOGUE_IMAGES=/app/demo
USER nexora
EXPOSE 8000
CMD ["uvicorn", "nexora.main:create_app", "--factory", "--host", "0.0.0.0", "--no-access-log"]

FROM dependencies AS intelligence-dependencies
RUN --mount=type=cache,target=/root/.cache/pip pip install --index-url https://download.pytorch.org/whl/cpu torch==2.13.0 torchvision==0.28.0 \
    && python -c "import subprocess, tomllib; config=tomllib.load(open('pyproject.toml','rb')); subprocess.check_call(['pip','install',*config['project']['optional-dependencies']['intelligence']])"

FROM intelligence-dependencies AS intelligence
COPY --from=runtime /app /app
ENV NEXORA_CATALOGUE_IMAGES=/app/demo
USER nexora
EXPOSE 8000
CMD ["uvicorn", "nexora.main:create_app", "--factory", "--host", "0.0.0.0", "--no-access-log"]
