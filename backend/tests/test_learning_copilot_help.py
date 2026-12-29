import sys
import unittest
from pathlib import Path

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.ai.instructions import LIFEOS_SYSTEM_INSTRUCTION, build_system_instruction


class TestLearningCopilotHelp(unittest.TestCase):
    def test_system_instruction_includes_accurate_lifeos_product_help(self):
        self.assertIn("LifeOS product help", LIFEOS_SYSTEM_INSTRUCTION)
        for expected in (
            "Home Dashboard",
            "Quick Actions",
            "Morning Briefing",
            "Tasks & Routines",
            "Remind me (Alarm)",
            "Calendar & Schedule",
            "Day, Week, and Month",
            "Finance & Budgets",
            "Edit budget",
            "Weekly Pace",
            "AI Data & Privacy",
            "Finance context is OFF by default",
            "Pending Approval",
            "Learning Centre",
            "Practice Sandbox",
            "never invent unsupported features or bypass permissions or confirmations",
        ):
            self.assertIn(expected, LIFEOS_SYSTEM_INSTRUCTION)

    def test_build_system_instruction_with_tools_preserves_help_and_safety_boundaries(self):
        prompt = build_system_instruction(
            available_tool_names=("list_tasks", "prepare_task_composer", "list_calendar_events")
        )
        self.assertIn("LifeOS product help", prompt)
        self.assertIn("view or modify Finance records", prompt)
        self.assertIn("never creating or saving a Task directly", prompt)
        self.assertIn("Pending approval", prompt)


if __name__ == "__main__":
    unittest.main()
