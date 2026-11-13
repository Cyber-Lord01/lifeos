"""Framework-independent exceptions raised by LifeOS domain services."""


class DomainServiceError(Exception):
    """Base exception for all LifeOS domain service errors."""


class DomainValidationError(DomainServiceError):
    """Raised when domain service query or filter inputs fail validation."""

    def __init__(self, message: str, *, field: str | None = None) -> None:
        super().__init__(message)
        self.field = field


class EntityNotFoundError(DomainServiceError):
    """Raised when an owned domain entity cannot be found for the caller."""

    def __init__(self, message: str, *, entity_type: str, lookup_key: str) -> None:
        super().__init__(message)
        self.entity_type = entity_type
        self.lookup_key = lookup_key


class TaskNotFoundError(EntityNotFoundError):
    """Raised when a Task record does not exist or is not owned by the caller."""

    def __init__(self, message: str, *, lookup_key: str) -> None:
        super().__init__(message, entity_type="task", lookup_key=lookup_key)


class CalendarEventNotFoundError(EntityNotFoundError):
    """Raised when a CalendarEvent record does not exist or is not owned by the caller."""

    def __init__(self, message: str, *, lookup_key: str) -> None:
        super().__init__(message, entity_type="calendar_event", lookup_key=lookup_key)
