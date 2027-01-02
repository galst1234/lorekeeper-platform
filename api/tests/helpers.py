import re
import uuid
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from api.models import (
    Campaign,
    CampaignCalendar,
    CampaignMember,
    Character,
    CharacterType,
    ChronicleEntry,
    Item,
    Location,
    Map,
    MapPin,
    MemberRole,
    Quest,
    QuestGroup,
    QuestStatus,
    Secret,
    User,
    UserAuthMethod,
)
from api.services.secrets import SECRET_ENTITY_MAPPING, SecretEntityType


async def make_map_pin(
    database_session: AsyncSession,
    *,
    map_id: uuid.UUID,
    x: float = 0.25,
    y: float = 0.75,
    label: str | None = None,
    location_id: uuid.UUID | None = None,
) -> MapPin:
    pin = MapPin(map_id=map_id, x=x, y=y, label=label, location_id=location_id)
    database_session.add(pin)
    await database_session.flush()
    return pin


def build_map_pin(
    *,
    map_id: uuid.UUID | None = None,
    x: float = 0.25,
    y: float = 0.75,
    label: str | None = None,
    location: Location | None = None,
) -> MapPin:
    now = datetime.now(UTC)
    return MapPin(
        id=uuid.uuid4(),
        map_id=map_id or uuid.uuid4(),
        x=x,
        y=y,
        label=label,
        location_id=location.id if location else None,
        location=location,
        created_at=now,
        updated_at=now,
    )


async def make_user(
    db: AsyncSession,
    *,
    supertokens_user_id: str,
    email: str,
    display_name: str = "Test User",
) -> User:
    user = User(email=email, display_name=display_name)
    db.add(user)
    await db.flush()
    db.add(UserAuthMethod(user_id=user.id, provider="emailpassword", supertokens_user_id=supertokens_user_id))
    await db.flush()
    return user


async def make_campaign(
    db: AsyncSession,
    *,
    owner_id: uuid.UUID,
    name: str = "Test Campaign",
    slug_label: str = "test-campaign",
    slug_id: str = "aabbccdd",
    description: str | None = None,
    invite_code: str | None = None,
    created_at: datetime | None = None,
) -> Campaign:
    campaign = Campaign(
        owner_id=owner_id,
        name=name,
        description=description,
        slug_label=slug_label,
        slug_id=slug_id,
        invite_code=invite_code,
    )
    if created_at is not None:
        campaign.created_at = created_at
    db.add(campaign)
    await db.flush()
    gm_member = CampaignMember(campaign_id=campaign.id, user_id=owner_id, role=MemberRole.GM)
    db.add(gm_member)
    await db.flush()
    return campaign


async def make_character(
    db: AsyncSession,
    *,
    campaign_id: uuid.UUID,
    name: str = "Test Character",
    slug: str | None = None,
    character_type: CharacterType = CharacterType.PC,
    description: str | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Character:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    character = Character(
        campaign_id=campaign_id,
        slug=slug,
        name=name,
        character_type=character_type,
        description=description,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
    )
    db.add(character)
    await db.flush()
    return character


async def make_item(
    db: AsyncSession,
    *,
    campaign_id: uuid.UUID,
    name: str = "Test Item",
    slug: str | None = None,
    description: str | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Item:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    item = Item(
        campaign_id=campaign_id,
        slug=slug,
        name=name,
        description=description,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
    )
    db.add(item)
    await db.flush()
    return item


async def make_chronicle_entry(
    db: AsyncSession,
    *,
    campaign_id: uuid.UUID,
    title: str = "Test Entry",
    slug: str | None = None,
    occurred_at: datetime | None = None,
    body: str | None = None,
    author_id: uuid.UUID | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> ChronicleEntry:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    if occurred_at is None:
        occurred_at = datetime.now(UTC)
    entry = ChronicleEntry(
        campaign_id=campaign_id,
        slug=slug,
        title=title,
        occurred_at=occurred_at,
        body=body,
        author_id=author_id,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
    )
    db.add(entry)
    await db.flush()
    return entry


async def make_location(
    db: AsyncSession,
    *,
    campaign_id: uuid.UUID,
    name: str = "Tavern",
    slug: str | None = None,
    description: str | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Location:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    location = Location(
        campaign_id=campaign_id,
        slug=slug,
        name=name,
        description=description,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
    )
    db.add(location)
    await db.flush()
    return location


async def make_map(
    database_session: AsyncSession,
    *,
    campaign_id: uuid.UUID,
    name: str = "Test Map",
    slug: str | None = None,
    description: str | None = None,
    image_key: str | None = None,
    tags: list[str] | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Map:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    campaign_map = Map(
        campaign_id=campaign_id,
        slug=slug,
        name=name,
        description=description,
        image_key=image_key,
        tags=tags or [],
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
    )
    database_session.add(campaign_map)
    await database_session.flush()
    return campaign_map


async def make_quest(
    db: AsyncSession,
    *,
    campaign_id: uuid.UUID,
    title: str = "Test Quest",
    slug: str | None = None,
    description: str | None = None,
    status: QuestStatus = QuestStatus.ACTIVE,
    group_id: uuid.UUID | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Quest:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    quest = Quest(
        campaign_id=campaign_id,
        slug=slug,
        title=title,
        description=description,
        status=status,
        group_id=group_id,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
    )
    db.add(quest)
    await db.flush()
    return quest


async def make_quest_group(
    db: AsyncSession,
    *,
    campaign_id: uuid.UUID,
    name: str = "Act One",
    parent_id: uuid.UUID | None = None,
    position: int = 0,
) -> QuestGroup:
    group = QuestGroup(campaign_id=campaign_id, name=name, parent_id=parent_id, position=position)
    db.add(group)
    await db.flush()
    return group


def build_quest_group(
    *,
    campaign_id: uuid.UUID | None = None,
    name: str = "Act One",
    parent_id: uuid.UUID | None = None,
    position: int = 0,
) -> QuestGroup:
    now = datetime.now(UTC)
    return QuestGroup(
        id=uuid.uuid4(),
        campaign_id=campaign_id or uuid.uuid4(),
        name=name,
        parent_id=parent_id,
        position=position,
        created_at=now,
        updated_at=now,
    )


async def make_member(
    db: AsyncSession,
    *,
    campaign_id: uuid.UUID,
    user_id: uuid.UUID,
    role: MemberRole = MemberRole.PLAYER,
) -> CampaignMember:
    member = CampaignMember(campaign_id=campaign_id, user_id=user_id, role=role)
    db.add(member)
    await db.flush()
    return member


# --- In-memory builders (never persisted) ---
#
# For solitary router tests: the object is only read by the route/mocked
# service layer in-process, never queried back from a database. Use the
# `make_*` factories above instead when a test needs the row to actually
# exist for a real query (sociable service tests, e.g.).


def build_campaign(
    *,
    name: str = "Test Campaign",
    description: str | None = None,
    slug_label: str = "test-campaign",
    slug_id: str = "aabbccdd",
    invite_code: str | None = None,
) -> Campaign:
    now = datetime.now(UTC)
    return Campaign(
        id=uuid.uuid4(),
        owner_id=uuid.uuid4(),
        name=name,
        description=description,
        slug_label=slug_label,
        slug_id=slug_id,
        invite_code=invite_code,
        created_at=now,
        updated_at=now,
    )


def build_campaign_calendar(
    *,
    campaign_id: uuid.UUID,
    definition: dict | None = None,
    current_day: int = 0,
) -> CampaignCalendar:
    now = datetime.now(UTC)
    return CampaignCalendar(
        id=uuid.uuid4(),
        campaign_id=campaign_id,
        current_day=current_day,
        definition=(
            definition
            if definition is not None
            else {
                "schema_version": 1,
                "name": "Calendar",
                "weekdays": ["A", "B"],
                "months": [{"name": "One", "days": 10}],
                "special_days": [],
                "leap": None,
                "timeline_start_year": 1,
            }
        ),
        created_at=now,
        updated_at=now,
    )


def build_member(
    *,
    campaign_id: uuid.UUID | None = None,
    user_id: uuid.UUID | None = None,
    role: MemberRole = MemberRole.GM,
) -> CampaignMember:
    return CampaignMember(
        campaign_id=campaign_id or uuid.uuid4(),
        user_id=user_id or uuid.uuid4(),
        role=role,
        joined_at=datetime.now(UTC),
    )


def build_user(*, email: str = "test@example.com", display_name: str | None = "Test User") -> User:
    now = datetime.now(UTC)
    return User(id=uuid.uuid4(), email=email, display_name=display_name, created_at=now, updated_at=now)


def build_character(
    *,
    campaign_id: uuid.UUID | None = None,
    name: str = "Test Character",
    slug: str | None = None,
    character_type: CharacterType = CharacterType.PC,
    description: str | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
    image_key: str | None = None,
    tags: list[str] | None = None,
) -> Character:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    now = datetime.now(UTC)
    return Character(
        id=uuid.uuid4(),
        campaign_id=campaign_id or uuid.uuid4(),
        slug=slug,
        name=name,
        character_type=character_type,
        description=description,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
        image_key=image_key,
        tags=tags or [],
        created_at=now,
        updated_at=now,
    )


def build_item(
    *,
    campaign_id: uuid.UUID | None = None,
    name: str = "Test Item",
    slug: str | None = None,
    description: str | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
    image_key: str | None = None,
    tags: list[str] | None = None,
) -> Item:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    now = datetime.now(UTC)
    return Item(
        id=uuid.uuid4(),
        campaign_id=campaign_id or uuid.uuid4(),
        slug=slug,
        name=name,
        description=description,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
        image_key=image_key,
        tags=tags or [],
        created_at=now,
        updated_at=now,
    )


def build_location(
    *,
    campaign_id: uuid.UUID | None = None,
    name: str = "Test Location",
    slug: str | None = None,
    description: str | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
    image_key: str | None = None,
    tags: list[str] | None = None,
) -> Location:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    now = datetime.now(UTC)
    return Location(
        id=uuid.uuid4(),
        campaign_id=campaign_id or uuid.uuid4(),
        slug=slug,
        name=name,
        description=description,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
        image_key=image_key,
        tags=tags or [],
        created_at=now,
        updated_at=now,
    )


def build_map(
    *,
    campaign_id: uuid.UUID | None = None,
    name: str = "Test Map",
    slug: str | None = None,
    description: str | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
    image_key: str | None = None,
    tags: list[str] | None = None,
) -> Map:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    now = datetime.now(UTC)
    return Map(
        id=uuid.uuid4(),
        campaign_id=campaign_id or uuid.uuid4(),
        slug=slug,
        name=name,
        description=description,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
        image_key=image_key,
        tags=tags or [],
        created_at=now,
        updated_at=now,
    )


def build_quest(
    *,
    campaign_id: uuid.UUID | None = None,
    title: str = "Test Quest",
    slug: str | None = None,
    description: str | None = None,
    status: QuestStatus = QuestStatus.ACTIVE,
    group_id: uuid.UUID | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
    tags: list[str] | None = None,
) -> Quest:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    now = datetime.now(UTC)
    return Quest(
        id=uuid.uuid4(),
        campaign_id=campaign_id or uuid.uuid4(),
        slug=slug,
        title=title,
        description=description,
        status=status,
        group_id=group_id,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
        tags=tags or [],
        created_at=now,
        updated_at=now,
    )


def build_chronicle_entry(
    *,
    campaign_id: uuid.UUID | None = None,
    title: str = "Test Entry",
    slug: str | None = None,
    occurred_at: datetime | None = None,
    body: str | None = None,
    author_id: uuid.UUID | None = None,
    author: User | None = None,
    restricted: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
    tags: list[str] | None = None,
) -> ChronicleEntry:
    if slug is None:
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    if occurred_at is None:
        occurred_at = datetime.now(UTC)
    now = datetime.now(UTC)
    return ChronicleEntry(
        id=uuid.uuid4(),
        campaign_id=campaign_id or uuid.uuid4(),
        slug=slug,
        title=title,
        occurred_at=occurred_at,
        body=body,
        author_id=author_id,
        author=author,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
        tags=tags or [],
        created_at=now,
        updated_at=now,
    )


def build_secret(
    *,
    entity_type: SecretEntityType = SecretEntityType.CHARACTER,
    entity_id: uuid.UUID | None = None,
    title: str | None = None,
    content: str = "A hidden truth.",
    restricted: bool = True,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Secret:
    _, foreign_key = SECRET_ENTITY_MAPPING[entity_type]
    now = datetime.now(UTC)
    return Secret(
        id=uuid.uuid4(),
        **{foreign_key.key: entity_id or uuid.uuid4()},
        title=title,
        content=content,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
        created_at=now,
        updated_at=now,
    )


async def make_secret(
    database_session: AsyncSession,
    *,
    entity_type: SecretEntityType = SecretEntityType.CHARACTER,
    entity_id: uuid.UUID,
    title: str | None = None,
    content: str = "A hidden truth.",
    restricted: bool = True,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Secret:
    secret = build_secret(
        entity_type=entity_type,
        entity_id=entity_id,
        title=title,
        content=content,
        restricted=restricted,
        audience_user_ids=audience_user_ids,
    )
    database_session.add(secret)
    await database_session.flush()
    return secret
