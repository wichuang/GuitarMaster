import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from gemini_analyzer import (
    _create_interaction_with_retry,
    _is_zero_quota_error,
    clear_model_cooldowns,
    get_model_cooldowns,
)


class _FakeInteractions:
    def __init__(self, behaviors):
        self.behaviors = behaviors
        self.calls = []

    def create(self, model, input, response_format):
        self.calls.append(model)
        action = self.behaviors.get(model)
        if isinstance(action, Exception):
            raise action
        return SimpleNamespace(output_text=action)


class _FakeClient:
    def __init__(self, behaviors):
        self.interactions = _FakeInteractions(behaviors)


class TestGeminiRetryAndCircuitBreaker(unittest.TestCase):
    def setUp(self):
        clear_model_cooldowns()

    def tearDown(self):
        clear_model_cooldowns()

    def test_zero_quota_detection(self):
        err = RuntimeError(
            "Error code: 429 - {'error': {'message': 'Rate limit exceeded for model gemini-4-neon "
            "(limit: 0 input tokens per minute on Free Tier).', 'code': 'too_many_requests'}}"
        )
        self.assertTrue(_is_zero_quota_error(err))
        self.assertFalse(_is_zero_quota_error(RuntimeError("Error code: 503 - service_unavailable")))

    def test_zero_quota_immediately_falls_back_and_caches_cooldown(self):
        zero_quota_err = RuntimeError(
            "Error code: 429 - limit: 0 input tokens per minute on Free Tier"
        )
        client = _FakeClient(
            {
                "gemini-4-neon": zero_quota_err,
                "gemini-4-hydrogen": '{"ok": true}',
            }
        )

        # 第一次呼叫：gemini-4-neon 只嘗試 1 次即熔斷，立刻切到 gemini-4-hydrogen 成功
        interaction, used_model = _create_interaction_with_retry(
            client=client,
            primary_model="gemini-4-neon",
            input_payload=[{"type": "text", "text": "test"}],
            schema={},
        )
        self.assertEqual(used_model, "gemini-4-hydrogen")
        self.assertEqual(interaction.output_text, '{"ok": true}')
        self.assertEqual(client.interactions.calls, ["gemini-4-neon", "gemini-4-hydrogen"])
        self.assertIn("gemini-4-neon", get_model_cooldowns())

        # 第二次呼叫（跨批次）：已熔斷的 gemini-4-neon 應直接跳過，不再浪費請求
        client.interactions.calls.clear()
        _, used_model_2 = _create_interaction_with_retry(
            client=client,
            primary_model="gemini-4-neon",
            input_payload=[{"type": "text", "text": "test2"}],
            schema={},
        )
        self.assertEqual(used_model_2, "gemini-4-hydrogen")
        self.assertEqual(client.interactions.calls, ["gemini-4-hydrogen"])

    def test_all_models_cooled_down_fails_fast(self):
        err_429 = RuntimeError("Error code: 429 - limit: 0 input tokens per minute on Free Tier")
        client = _FakeClient(
            {
                "gemini-4-hydrogen": err_429,
                "gemini-3.5-flash-lite": err_429,
                "gemini-4-neon": err_429,
            }
        )
        with self.assertRaises(RuntimeError):
            _create_interaction_with_retry(
                client=client,
                primary_model="gemini-4-hydrogen",
                input_payload=[],
                schema={},
            )
        self.assertEqual(len(client.interactions.calls), 3)

        # 再次呼叫應完全不打任何 API，立即失敗
        client.interactions.calls.clear()
        with self.assertRaises(RuntimeError) as ctx:
            _create_interaction_with_retry(
                client=client,
                primary_model="gemini-4-hydrogen",
                input_payload=[],
                schema={},
            )
        self.assertEqual(client.interactions.calls, [])
        self.assertIn("冷卻中", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
