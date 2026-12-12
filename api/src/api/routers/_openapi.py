from typing import Any

_Responses = dict[int | str, dict[str, Any]]

UNAUTHENTICATED: _Responses = {401: {"description": "Not authenticated"}}
FORBIDDEN: _Responses = {403: {"description": "Forbidden"}}
NOT_FOUND: _Responses = {404: {"description": "Not found"}}
CONFLICT: _Responses = {409: {"description": "Conflict"}}
INVALID_AUDIENCE: _Responses = {
    422: {
        "description": (
            "Invalid request or audience; audience users must be campaign members "
            "and restricted non-GM requesters must retain access"
        )
    }
}
INVALID_IN_WORLD_DATE: _Responses = {
    422: {"description": "Invalid request or in-world date; a configured calendar and supported days are required"}
}
INVALID_IMAGE: _Responses = {400: {"description": "Image is not a supported type or exceeds the size limit"}}

INVALID_AUDIENCE_OR_IN_WORLD_DATE: _Responses = {
    422: {
        "description": (
            "Invalid request, audience, or in-world date; audience users must be campaign members, "
            "restricted non-GM requesters must retain access, "
            "and dates require a configured calendar and supported days"
        )
    }
}
