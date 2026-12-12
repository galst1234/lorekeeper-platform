from sqlalchemy import Select, any_, or_

from api.models import AudienceMixin, CampaignMember, MemberRole


def apply_visibility_filter(query: Select, model: type[AudienceMixin], member: CampaignMember) -> Select:
    if member.role == MemberRole.GM:
        return query
    return query.where(or_(model.restricted.is_(False), any_(model.audience_user_ids) == member.user_id))
