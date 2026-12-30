from alembic import context

from nexora.catalog import models as catalog_models
from nexora.commerce import models as commerce_models
from nexora.compatibility import models as compatibility_models
from nexora.contracts import models as contract_models
from nexora.core.config import Settings
from nexora.db.base import Base
from nexora.db.session import database_engine
from nexora.engagement import models as engagement_models
from nexora.identity import models as identity_models
from nexora.intelligence import models as intelligence_models
from nexora.missions import models as mission_models
from nexora.recovery import models as recovery_models
from nexora.sourcing import models as sourcing_models
from nexora.support import models as support_models
from nexora.twins import models as twin_models

# Import the modules so every owned table is registered on Base.
assert (
    catalog_models.Base
    is commerce_models.Base
    is identity_models.Base
    is intelligence_models.Base
    is compatibility_models.Base
    is mission_models.Base
    is recovery_models.Base
    is contract_models.Base
    is sourcing_models.Base
    is twin_models.Base
    is engagement_models.Base
    is support_models.Base
    is Base
)


def migrate(connection):
    context.configure(
        connection=connection, target_metadata=Base.metadata, compare_type=True
    )
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    context.configure(
        dialect_name="postgresql", target_metadata=Base.metadata, literal_binds=True
    )
    with context.begin_transaction():
        context.run_migrations()
else:
    connection = context.config.attributes.get("connection")
    if connection is not None:
        migrate(connection)
    else:
        database_url = Settings().db_url
        if database_url is None:
            raise RuntimeError("Set NEXORA_DATABASE_URL or NEXORA_DB_* for migrations")
        engine = database_engine(database_url)
        try:
            with engine.connect() as connection:
                migrate(connection)
        finally:
            engine.dispose()
