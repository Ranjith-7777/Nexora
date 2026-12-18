# Database migrations

Alembic revision `0001` creates the marketplace and identity foundation and
seeds role names. Revision `0002` adds catalogue review, seller delivery
estimates, and checkout attempts without replacing the database volume.
Compose runs `alembic upgrade head` in the `migrate` job
before the API starts. Running it again at head is safe.

From the project root, a Python virtual environment with the backend
installed can generate and inspect revisions against a configured development
database.

```powershell
.\.venv\Scripts\alembic.exe -c backend/alembic.ini current
.\.venv\Scripts\alembic.exe -c backend/alembic.ini revision --autogenerate -m "describe change"
.\.venv\Scripts\alembic.exe -c backend/alembic.ini check
```

Review generated operations and test upgrade and rollback in an isolated
database before shipping. The base downgrade drops the Phase 2 schema and its
data. See the [database guide](../../docs/database.md).

Compose enables the vector extension on fresh PostgreSQL volumes using
`infra/postgres/init-vector.sql`. That infrastructure bootstrap creates no
commerce tables. PostgreSQL runs initialization scripts only when its data
directory is empty.
