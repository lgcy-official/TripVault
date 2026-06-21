# TripVault

**TripVault is the travel agent that remembers how you actually like to travel.**

TripVault was built for the **Agents you Love: Context over Amnesia** hackathon. It uses HydraDB as long-term memory for a travel-planning agent that recalls past trips, preferences, constraints, and mistakes before creating a new itinerary. Each generated trip is written back into memory so the product evolves across sessions.

## What It Does

- Remembers travel preferences such as pace, food constraints, budget style, favorite trip moments, and past mistakes.
- Recalls HydraDB memory before planning so each itinerary reflects historical context.
- Generates personalized trip plans with OpenAI.
- Saves each generated trip as an expandable card.
- Visualizes past and future destinations on an interactive globe with country outlines, labels, dots, and route lines.
- Shows execution logs proving HydraDB reads and writes happened during the workflow.

## Hackathon Requirements

TripVault directly satisfies the memory-focused requirements:

- **HydraDB usage:** HydraDB is the primary memory store. The app writes memories through `POST /context/ingest` and recalls context through `POST /query`.
- **Persistent memory logic:** user travel signals and generated trip plans persist across sessions in HydraDB.
- **Context-aware execution:** new itineraries change based on recalled past preferences, prior trips, and constraints.
- **Execution traces:** the UI shows HydraDB query/write events, request IDs, latencies, and OpenAI generation status.

## Tech Stack

- Ruby standard library server via `WEBrick`
- Vanilla HTML, CSS, and JavaScript
- HydraDB v2 REST API
- OpenAI Chat Completions API
- Local TopoJSON world map asset for the interactive globe

No package install is required.

## Project Structure

```text
tripvault/
  public/
    index.html              # App shell
    app.js                  # UI, trip cards, globe, API calls
    styles.css              # Product styling
    countries-110m.json     # Local world map geometry
  server.rb                 # Static server + HydraDB/OpenAI API routes
  package.json              # Convenience scripts
  .env.example              # Safe environment template
  .gitignore                # Keeps secrets out of git
```

## Environment Variables

Create a local environment file:

```bash
cp .env.example .env.local
```

Then fill in:

```bash
HYDRA_DB_API_KEY=your_hydradb_api_key
HYDRA_DB_TENANT_ID=hackathon
OPENAI_API_KEY=your_openai_api_key
HYDRA_DB_BASE_URL=https://api.hydradb.com
OPENAI_MODEL=gpt-4.1-mini
PORT=3000
```

`.env.local` is ignored by git and must not be committed.

## Run Locally

```bash
ruby server.rb
```

Open:

```text
http://localhost:3000
```

## Demo Flow

1. Confirm the status badge shows `HydraDB live · OpenAI live`.
2. If this is a fresh HydraDB tenant or sub-tenant, seed the demo memory:

```bash
curl -X POST http://localhost:3000/api/seed \
  -H "Content-Type: application/json" \
  -d '{"userId":"demo_traveler","userName":"Vince"}'
```

3. Ask for a trip, for example:

```text
Plan 4 slow days in Lisbon for me and my vegetarian partner. Keep it walkable, not museum-heavy, and avoid early mornings.
```

4. Show the generated trip card on the right.
5. Expand the card to show the full itinerary.
6. Show the globe with country labels, destination dots, and route lines.
7. Point to the execution trace:
   - `hydradb.query: success`
   - `openai.generate: success`
   - `hydradb.ingest: success`

## API Routes

- `GET /api/status`
  Returns whether HydraDB/OpenAI credentials are configured.

- `POST /api/config`
  Saves local credentials to `.env.local` and validates HydraDB.

- `POST /api/seed`
  Writes initial travel memories into HydraDB for the demo traveler.

- `POST /api/plan`
  Queries HydraDB memory, generates a trip plan, writes the interaction back to HydraDB, and returns logs plus itinerary data.

## Security Notes

- Real API keys belong only in `.env.local`.
- `.env.local` is ignored by git.
- `.env.example` contains placeholders only and is safe to commit.
- Rotate any API key that was pasted into a chat, recording, or public channel.

## GitHub Push Checklist

Before pushing:

```bash
git status
git check-ignore -v .env.local
git ls-files | grep env
```

Expected:

- `.env.local` is ignored.
- `.env.example` is tracked.
- No real API keys appear in tracked files.

Push:

```bash
git add .
git commit -m "Build TripVault hackathon prototype"
git push origin main
```
