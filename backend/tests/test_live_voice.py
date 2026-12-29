import base64
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from app.api.deps import get_current_active_user
from app.api.v1.endpoints.ai import _format_chat_message_with_active_draft, _LIVE_VOICE_MODE_GUIDANCE
from app.core.config import settings
from app.schemas.ai import AIChatRequest
from main import app


class TestLifeOSLiveVoiceBackend(unittest.TestCase):
    def test_voice_mode_prepends_conversational_guidance_without_affecting_text_chat(self):
        text_req = AIChatRequest(message="Create a Python task for me")
        self.assertEqual(_format_chat_message_with_active_draft(text_req), "Create a Python task for me")

        voice_req = AIChatRequest(message="Create a Python task for me", voice_mode=True)
        formatted = _format_chat_message_with_active_draft(voice_req)
        self.assertIn(_LIVE_VOICE_MODE_GUIDANCE, formatted)
        self.assertIn("User said: Create a Python task for me", formatted)

    def test_transcribe_endpoint_validates_and_returns_groq_whisper_text(self):
        fake_user = MagicMock()
        fake_user.id = 42
        app.dependency_overrides[get_current_active_user] = lambda: fake_user

        try:
            client = TestClient(app)

            # Invalid base64 rejected with 400
            with patch.object(settings, "GROQ_API_KEY", "test-groq-key"):
                bad_resp = client.post(
                    "/api/v1/ai/transcribe",
                    json={"audio_base64": "!!!not-base64!!!", "mime_type": "audio/webm"},
                )
                self.assertEqual(bad_resp.status_code, 400)

            # Valid base64 calls Groq Whisper and returns transcript
            fake_httpx_resp = MagicMock()
            fake_httpx_resp.status_code = 200
            fake_httpx_resp.json.return_value = {"text": "Create a Python task for tomorrow"}

            fake_client_instance = AsyncMock()
            fake_client_instance.post = AsyncMock(return_value=fake_httpx_resp)
            fake_client_cm = AsyncMock()
            fake_client_cm.__aenter__ = AsyncMock(return_value=fake_client_instance)
            fake_client_cm.__aexit__ = AsyncMock(return_value=None)

            sample_b64 = base64.b64encode(b"fake-webm-audio-bytes").decode("ascii")
            with patch.object(settings, "GROQ_API_KEY", "test-groq-key"), patch(
                "app.api.v1.endpoints.ai.httpx.AsyncClient", return_value=fake_client_cm
            ):
                ok_resp = client.post(
                    "/api/v1/ai/transcribe",
                    json={"audio_base64": sample_b64, "mime_type": "audio/webm"},
                )
                self.assertEqual(ok_resp.status_code, 200, ok_resp.text)
                body = ok_resp.json()
                self.assertEqual(body["text"], "Create a Python task for tomorrow")
                self.assertEqual(body["provider"], "groq")
                self.assertEqual(body["model"], "whisper-large-v3-turbo")
        finally:
            app.dependency_overrides.pop(get_current_active_user, None)


if __name__ == "__main__":
    unittest.main()
