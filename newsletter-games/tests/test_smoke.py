"""Smoke tests for the Newsletter Games project."""

import os
import unittest

PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class TestNewsletterGamesSmoke(unittest.TestCase):
    """Verify that key project files exist."""

    EXPECTED_FILES = [
        "server.py",
        "index.html",
        "requirements.txt",
        "init_db.py",
        "manage.py",
    ]

    def test_expected_files_exist(self):
        """Key project files should be present."""
        for filename in self.EXPECTED_FILES:
            path = os.path.join(PROJECT_DIR, filename)
            self.assertTrue(
                os.path.isfile(path),
                f"Expected file missing: {filename}",
            )

    def test_server_module_exists(self):
        """server.py should exist and be non-empty."""
        server_path = os.path.join(PROJECT_DIR, "server.py")
        self.assertTrue(os.path.isfile(server_path))
        self.assertGreater(
            os.path.getsize(server_path), 0, "server.py should not be empty"
        )

    def test_penalty_pressure_game_present(self):
        """June 2026 'After-Hours Shootout' game files exist and are registered."""
        game_dir = os.path.join(PROJECT_DIR, "games", "penalty-pressure")
        for fname in ("index.html", "game.js", "audio.js"):
            path = os.path.join(game_dir, fname)
            self.assertTrue(
                os.path.isfile(path),
                f"Expected penalty-pressure file missing: {fname}",
            )
            self.assertGreater(
                os.path.getsize(path), 0, f"{fname} should not be empty"
            )

    def test_penalty_pressure_seeded(self):
        """penalty-pressure is seeded as a game and featured by the 2026-06 edition."""
        with open(os.path.join(PROJECT_DIR, "init_db.py"), encoding="utf-8") as fh:
            seed = fh.read()
        self.assertIn('"penalty-pressure", "Penalty Pressure"', seed)
        self.assertIn('"2026-06"', seed)
        # the June edition row must point at the new game
        self.assertIn('"penalty-pressure",     0, "2026-07-31"', seed)

    def test_red_carpet_rush_game_present(self):
        """August 2026 'FLASH! Red Carpet Rush' game files exist."""
        game_dir = os.path.join(PROJECT_DIR, "games", "red-carpet-rush")
        for fname in ("index.html", "game.js", "audio.js"):
            path = os.path.join(game_dir, fname)
            self.assertTrue(
                os.path.isfile(path),
                f"Expected red-carpet-rush file missing: {fname}",
            )
            self.assertGreater(
                os.path.getsize(path), 0, f"{fname} should not be empty"
            )

    def test_red_carpet_rush_seeded(self):
        """red-carpet-rush is seeded and featured by the 2026-08 edition."""
        with open(os.path.join(PROJECT_DIR, "init_db.py"), encoding="utf-8") as fh:
            seed = fh.read()
        self.assertIn('"red-carpet-rush", "FLASH! Red Carpet Rush"', seed)
        self.assertIn('"red-carpet-rush",      0, "2026-08-31"', seed)
        # tax-tetris was displaced from 2027-04 by slide-deck-stacker (which
        # itself was displaced from 2026-09 by multiplex), not dropped from
        # the rotation. See test_multiplex_seeded_and_rotation below.
        self.assertIn('"tax-tetris",           0, "2027-06-30"', seed)

    def test_red_carpet_rush_registered_in_hub(self):
        """The hub needs both an icon and a static-mode entry or the tile is invisible."""
        with open(
            os.path.join(PROJECT_DIR, "assets", "hub.js"), encoding="utf-8"
        ) as fh:
            hub = fh.read()
        self.assertIn("'red-carpet-rush': '\\u{1F4F8}'", hub)
        self.assertIn("id: 'red-carpet-rush'", hub)

    def test_static_edition_points_at_december(self):
        """Static/GitHub-Pages mode reads the featured game from edition.json.

        Cut over to 2026-12/gate-change on the push date, before the November
        edition's own close date of 2026-11-30, for the Travel Edition newsletter
        that carries it (same precedent as the ghosts-on-mute, field-goal and
        MULTIPLEX cutovers). That retires ghosts-on-mute from the featured slot
        while its competition is still open, and this test is the record of it.

        The +11:00 offset on closesAt is correct for 2026-12-31: Melbourne
        daylight saving runs from 2026-10-04 to the first Sunday in April 2027.
        """
        import json

        with open(
            os.path.join(PROJECT_DIR, "assets", "edition.json"), encoding="utf-8"
        ) as fh:
            edition = json.load(fh)
        self.assertEqual(edition["slug"], "2026-12")
        self.assertEqual(edition["displayName"], "Travel Edition 2026: Gate Change")
        self.assertEqual(edition["featuredGameId"], "gate-change")
        self.assertEqual(edition["closesAt"], "2026-12-31T23:59:00+11:00")
        self.assertEqual(edition["maxAttempts"], 3)

    def test_multiplex_game_present(self):
        """September 2026 'MULTIPLEX' game files exist: shell, harness, all 9 screens."""
        game_dir = os.path.join(PROJECT_DIR, "games", "multiplex")
        for fname in ("index.html", "harness.js"):
            path = os.path.join(game_dir, fname)
            self.assertTrue(
                os.path.isfile(path), f"Expected multiplex file missing: {fname}"
            )
            self.assertGreater(
                os.path.getsize(path), 0, f"{fname} should not be empty"
            )
        screens = (
            "food-falls", "pivot", "sunnies-on", "nothing-but-net", "the-chase",
            "incoming", "dig", "make-the-gate", "compact",
        )
        for slug in screens:
            path = os.path.join(game_dir, "microgames", f"{slug}.js")
            self.assertTrue(
                os.path.isfile(path), f"Expected multiplex screen missing: {slug}.js"
            )
            self.assertGreater(
                os.path.getsize(path), 0, f"{slug}.js should not be empty"
            )

    def test_multiplex_seeded_and_rotation(self):
        """multiplex is seeded and takes 2026-09; slide-deck-stacker still has a slot."""
        with open(os.path.join(PROJECT_DIR, "init_db.py"), encoding="utf-8") as fh:
            seed = fh.read()
        self.assertIn('"multiplex", "MULTIPLEX"', seed)
        self.assertIn('"multiplex",            0, "2026-09-30"', seed)
        # slide-deck-stacker was displaced from 2026-09 by multiplex, not
        # dropped from the rotation (the flappy-brief mistake this rule exists
        # to prevent: a displaced game must land a slot in the same change).
        self.assertIn('"slide-deck-stacker",   0, "2027-04-30"', seed)

    def test_multiplex_registered_in_hub(self):
        """The hub needs both an icon and a static-mode entry or the tile is invisible."""
        with open(
            os.path.join(PROJECT_DIR, "assets", "hub.js"), encoding="utf-8"
        ) as fh:
            hub = fh.read()
        self.assertIn("'multiplex': '\\u{1F3AC}'", hub)
        self.assertIn("id: 'multiplex'", hub)

    def test_field_goal_game_present(self):
        """October 2026 'Field Goal at the 'G' files exist, plus the audio kit it borrows."""
        game_dir = os.path.join(PROJECT_DIR, "games", "field-goal")
        for fname in ("index.html", "game.js"):
            path = os.path.join(game_dir, fname)
            self.assertTrue(os.path.isfile(path), f"Expected field-goal file missing: {fname}")
            self.assertGreater(os.path.getsize(path), 0, f"{fname} should not be empty")
        with open(os.path.join(game_dir, "index.html"), encoding="utf-8") as fh:
            shell = fh.read()
        self.assertIn('src="../penalty-pressure/audio.js"', shell)
        self.assertTrue(os.path.isfile(os.path.join(PROJECT_DIR, "games", "penalty-pressure", "audio.js")))

    def test_field_goal_seeded_and_rotation(self):
        """field-goal takes 2026-10; the displaced budget-blitz lands a slot in the same change."""
        with open(os.path.join(PROJECT_DIR, "init_db.py"), encoding="utf-8") as fh:
            seed = fh.read()
        self.assertIn("\"field-goal\", \"Field Goal at the 'G\"", seed)
        self.assertIn('"field-goal",           0, "2026-10-31"', seed)
        self.assertIn('"budget-blitz",         0, "2027-07-31"', seed)

    def test_field_goal_registered_in_hub(self):
        """The hub needs both an icon and a static-mode entry or the tile is invisible."""
        with open(os.path.join(PROJECT_DIR, "assets", "hub.js"), encoding="utf-8") as fh:
            hub = fh.read()
        self.assertIn("'field-goal': '\\u{1F3C8}'", hub)
        self.assertIn("id: 'field-goal'", hub)

    def test_ghosts_on_mute_game_present(self):
        """Spooktober 2026 'Ghosts on Mute' files exist, plus the audio kit it borrows."""
        game_dir = os.path.join(PROJECT_DIR, "games", "ghosts-on-mute")
        for fname in ("index.html", "model.js", "art.js", "game.js"):
            path = os.path.join(game_dir, fname)
            self.assertTrue(os.path.isfile(path), f"Expected ghosts-on-mute file missing: {fname}")
            self.assertGreater(os.path.getsize(path), 0, f"{fname} should not be empty")
        with open(os.path.join(game_dir, "index.html"), encoding="utf-8") as fh:
            shell = fh.read()
        self.assertIn('src="../penalty-pressure/audio.js"', shell)
        self.assertTrue(os.path.isfile(os.path.join(PROJECT_DIR, "games", "penalty-pressure", "audio.js")))

    def test_ghosts_on_mute_seeded_and_rotation(self):
        """ghosts-on-mute takes 2026-11; the displaced merger-match lands a slot in the same change."""
        with open(os.path.join(PROJECT_DIR, "init_db.py"), encoding="utf-8") as fh:
            seed = fh.read()
        self.assertIn('"ghosts-on-mute", "Ghosts on Mute"', seed)
        self.assertIn('"ghosts-on-mute",       0, "2026-11-30"', seed)
        self.assertIn('"merger-match",         0, "2027-08-31"', seed)

    def test_ghosts_on_mute_registered_in_hub(self):
        """The hub needs both an icon and a static-mode entry or the tile is invisible."""
        with open(os.path.join(PROJECT_DIR, "assets", "hub.js"), encoding="utf-8") as fh:
            hub = fh.read()
        self.assertIn("'ghosts-on-mute': '\\u{1F47B}'", hub)
        self.assertIn("id: 'ghosts-on-mute'", hub)

    def test_gate_change_game_present(self):
        """Travel Edition 'Gate Change' files exist, plus the audio kit it borrows."""
        game_dir = os.path.join(PROJECT_DIR, "games", "gate-change")
        for fname in ("index.html", "model.js", "art.js", "game.js"):
            path = os.path.join(game_dir, fname)
            self.assertTrue(os.path.isfile(path), f"Expected gate-change file missing: {fname}")
            self.assertGreater(os.path.getsize(path), 0, f"{fname} should not be empty")
        with open(os.path.join(game_dir, "index.html"), encoding="utf-8") as fh:
            shell = fh.read()
        self.assertIn('src="../penalty-pressure/audio.js"', shell)

    def test_gate_change_seeded_and_rotation(self):
        """gate-change takes 2026-12; the displaced risk-radar lands a slot in the same change."""
        with open(os.path.join(PROJECT_DIR, "init_db.py"), encoding="utf-8") as fh:
            seed = fh.read()
        self.assertIn('"gate-change", "Gate Change"', seed)
        self.assertIn('"gate-change",          0, "2026-12-31"', seed)
        self.assertIn('"risk-radar",           0, "2027-09-30"', seed)

    def test_gate_change_registered_in_hub(self):
        """The hub needs both an icon and a static-mode entry or the tile is invisible."""
        with open(os.path.join(PROJECT_DIR, "assets", "hub.js"), encoding="utf-8") as fh:
            hub = fh.read()
        self.assertIn("'gate-change': '\\u2708\\uFE0F'", hub)
        self.assertIn("id: 'gate-change'", hub)

    def test_top_5_draft_game_present(self):
        """2026 Wrapped 'Top 5 Draft' files exist, plus the vendored GSAP, the Archivo subset and the audio kit it borrows."""
        game_dir = os.path.join(PROJECT_DIR, "games", "top-5-draft")
        for fname in ("index.html", "model.js", "art.js", "game.js"):
            path = os.path.join(game_dir, fname)
            self.assertTrue(os.path.isfile(path), f"Expected top-5-draft file missing: {fname}")
            self.assertGreater(os.path.getsize(path), 0, f"{fname} should not be empty")
        with open(os.path.join(game_dir, "index.html"), encoding="utf-8") as fh:
            shell = fh.read()
        self.assertIn('src="../penalty-pressure/audio.js"', shell)
        # the ported card flip, pack tear and deck pile keep their originals and LICENSE beside the cite
        for rel in ("assets/fonts/Archivo-subset.woff2", "assets/vendor/gsap@3.15.0/gsap.min.js",
                    "assets/vendor/gsap@3.15.0/SplitText.min.js",
                    "assets/vendor/3dtransforms@6f4c7fb/LICENSE-desandro.mit-license.org.html",
                    "assets/vendor/cardpacksim@cb0d392/LICENSE",
                    "assets/vendor/deck-of-cards@54f2c47/LICENSE"):
            self.assertTrue(os.path.isfile(os.path.join(PROJECT_DIR, rel)), rel)
            self.assertIn("../../" + rel, shell)
        self.assertTrue(os.path.isfile(os.path.join(PROJECT_DIR, "assets", "fonts", "Archivo-OFL.txt")))

    def test_top_5_draft_seeded_and_rotation(self):
        """top-5-draft takes 2027-01; the displaced pipeline-plumber lands a slot in the same change."""
        with open(os.path.join(PROJECT_DIR, "init_db.py"), encoding="utf-8") as fh:
            seed = fh.read()
        self.assertIn('"top-5-draft", "2026 Wrapped: Top 5 Draft"', seed)
        self.assertIn('"top-5-draft",          0, "2027-01-31"', seed)
        self.assertIn('"pipeline-plumber",     0, "2027-10-31"', seed)

    def test_top_5_draft_registered_in_hub(self):
        """The hub needs both an icon and a static-mode entry or the tile is invisible."""
        with open(os.path.join(PROJECT_DIR, "assets", "hub.js"), encoding="utf-8") as fh:
            hub = fh.read()
        self.assertIn("'top-5-draft': '\\u{1F381}'", hub)
        self.assertIn("id: 'top-5-draft'", hub)


if __name__ == "__main__":
    unittest.main()
