# Newsletter Games

Browser-based minigames platform for KPMG newsletter engagement. Staff authenticate with their `@kpmg.com.au` email and compete on a shared leaderboard across 17 themed games.

### Games

| Game | Description |
|---|---|
| Audit Ascent | Climbing/platformer |
| Budget Blitz | Budget management |
| Consultant Rush | Speed challenge |
| Deal Spell | Word/spelling game |
| Flappy Brief | Flappy Bird variant |
| KPI Catcher | Catching game |
| Merger Match | Memory matching |
| Pipeline Plumber | Pipe-connection puzzle |
| Risk Radar | Risk identification |
| Slide Deck Stacker | Stacking game |
| Strategy Snake | Snake variant |
| Tax Tetris | Tetris variant |
| Penalty Pressure | Penalty shootout (June 2026 World Cup edition) |
| FLASH! Red Carpet Rush | Paparazzi timing game (August 2026 edition) |
| MULTIPLEX | Nine-screen microgame gauntlet (September 2026 edition) |
| Field Goal at the 'G | Gridiron field goal kicking at the MCG (October 2026 edition) |
| Ghosts on Mute | Mute the haunted mics, leave the presenter alone (Spooktober 2026 edition) |
| Gate Change | Send travellers to the right gate as the board changes (Travel Edition, November 2026 issue) |
| 2026 Wrapped: Top 5 Draft | Put the newsletter's year in order, pack by pack, on the beat (2026 Wrapped, December 2026 issue) |

### Quick Start

```bash
cd internal/newsletter/games
python init_db.py          # Initialise SQLite database
python server.py           # Start HTTP server
```

### Architecture

- `server.py` — Lightweight HTTP server with JSON API (stdlib, same pattern as HORIZON)
- `init_db.py` — Database initialisation
- `index.html` — Game hub landing page
- `assets/` — Shared CSS (`hub.css`), JS (`hub.js`, `auth.js`, `leaderboard.js`, `game-engine.js`), plus `edition.json` (static-mode featured game)
- `games/`: 17 game directories, each with `index.html` and `game.js` (newer games add `audio.js`)
- `games.db` — SQLite database for scores and authentication

### Deployment

See `DEPLOY.md` for Azure deployment instructions. Includes `deploy_azure.sh`, `wsgi.py`, `startup.sh`, and `requirements.txt`.

Alternatively, run locally with `run_server.bat` or install as a Windows service with `install_service.bat`.
