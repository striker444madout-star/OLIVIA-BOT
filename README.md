# Olivia — Discord Moderation & Music Bot

**Olivia** is a modular, production-ready Discord bot built with **Node.js**, **discord.js v14**, **`@discordjs/voice`** (with native **DAVE E2EE** voice encryption via `@snazzah/davey`), **`ytdlp-nodejs` (`yt-dlp`)**, and **`ffmpeg-static`**.

---

## Features

### Moderation & Auto-Mod
- `/kick [user] [reason]` — Kick a member and DM them the reason.
- `/ban [user] [reason] [delete_days]` — Ban a user (even if they already left the server) with optional 0–7 days of message history deletion.
- `/unban [user_id] [reason]` — Unban a user by Discord ID.
- `/timeout [user] [duration_minutes] [reason]` — Temporarily mute/timeout a member (1–40,320 minutes / up to 28 days).
- `/untimeout [user] [reason]` — Remove an active timeout.
- `/clear [amount]` — Bulk delete 1–100 recent messages (safely skips messages older than 14 days).
- `/slowmode [seconds]` — Set channel slowmode (0–21,600 seconds; `0` disables).
- `/warn [user] [reason]` — Record persistent warnings to `data/warnings.json` and DM the member.
- `/warnings [user]` — View a member's warning history.
- `/automod status | toggle | invites | spam` — View and configure Auto-Mod per server at runtime (persisted to `data/automod.json`).
- **Mod-Log Channel**: Automatically sends formatted audit embeds (action, moderator, target, reason, channel, timestamp) to `MOD_LOG_CHANNEL_ID`.
- **Auto-Mod (`messageCreate`)**: Blocks unauthorized Discord invite links and rapid-fire/duplicate spam (exempts `Manage Messages` and `Administrator` members).
- **Member Join Logs & Optional Welcome (`guildMemberAdd`)**: Logs new joins to the mod-log channel and optionally welcomes them in `WELCOME_CHANNEL_ID`.

### Music Playback
- `/play [query]` — Play a song or playlist from a URL (YouTube, SoundCloud, etc.) or search query. Automatically joins your voice channel.
- `/pause` & `/resume` — Pause or resume the current track.
- `/skip` — Skip to the next song in the queue.
- `/stop` — Stop playback, clear the queue, and disconnect cleanly.
- `/queue [page]` — Paginated view of the current song and upcoming tracks.
- `/nowplaying` — Shows current track title, progress bar, duration, requester, and volume.
- `/volume [level]` — Adjust playback volume (`0`–`100`) live.
- **Resilient Voice Stack**: Per-guild queues, inline volume control, DAVE E2EE support (`@snazzah/davey`), YouTube Radio/Mix guard, automatic child-process cleanup (`yt-dlp` / `ffmpeg`), and auto-disconnect on queue inactivity or empty voice channels.

---

## Project Structure

```text
olivia-bot/
├── config.json                     # Non-secret defaults (colors, music & auto-mod settings)
├── .env.example                    # Environment variable template
├── package.json                    # Dependencies and scripts
├── data/                           # Local JSON persistence (created automatically)
│   ├── warnings.json               # Persistent moderation warnings
│   └── automod.json                # Per-guild Auto-Mod overrides
└── src/
    ├── index.js                    # Bot entry point, intents, command/event loader
    ├── deploy-commands.js          # Slash command registration script
    ├── commands/
    │   ├── moderation/
    │   │   ├── automod.js
    │   │   ├── ban.js
    │   │   ├── clear.js
    │   │   ├── kick.js
    │   │   ├── slowmode.js
    │   │   ├── timeout.js
    │   │   ├── unban.js
    │   │   ├── untimeout.js
    │   │   ├── warn.js
    │   │   └── warnings.js
    │   └── music/
    │       ├── nowplaying.js
    │       ├── pause.js
    │       ├── play.js
    │       ├── queue.js
    │       ├── resume.js
    │       ├── skip.js
    │       ├── stop.js
    │       └── volume.js
    ├── events/
    │   ├── guildMemberAdd.js       # Join logs & optional welcome message
    │   ├── interactionCreate.js    # Slash command dispatcher & error guard
    │   ├── messageCreate.js        # Auto-Mod (invite links & spam filter)
    │   ├── ready.js                # Startup log, presence, binary checks
    │   └── voiceStateUpdate.js     # Empty-channel & move/disconnect handling
    └── utils/
        ├── embeds.js               # Olivia embed builders & formatting helpers
        ├── logger.js               # Timestamped logger & mod-log sender
        ├── musicManager.js         # Per-guild voice queue & yt-dlp/ffmpeg pipeline
        ├── permissions.js          # User, bot, role-hierarchy & voice checks
        └── storage.js              # Atomic JSON persistence helper
```

---

## Step-by-Step Setup

### 1. Prerequisites
- **Node.js `>= 22.12.0`** (LTS or newer). Check with `node -v`.
- A Discord account with permission to manage a test server (**Manage Server**).

### 2. Create the Discord Application & Bot
1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) and sign in.
2. Click **New Application**, name it **Olivia**, and click **Create**.
3. Open **General Information** and copy the **Application ID** — this is your `CLIENT_ID`.
4. Open the **Bot** tab on the left:
   - Click **Reset Token** (and confirm), then copy the token — this is your `DISCORD_TOKEN`. **Never share or commit this token.**
   - Under **Privileged Gateway Intents**, enable:
     - **Server Members Intent** (`GuildMembers`)
     - **Message Content Intent** (`MessageContent`)
   - Click **Save Changes**.

### 3. Invite Olivia to Your Server
1. In the Developer Portal, go to **OAuth2 → URL Generator** (or **Installation**).
2. Under **Scopes**, check:
   - `bot`
   - `applications.commands`
3. Under **Bot Permissions**, check:
   - `Kick Members`
   - `Ban Members`
   - `Moderate Members` (for Timeout / Untimeout)
   - `Manage Channels` (for Slowmode)
   - `Manage Messages` (for Clear & Auto-Mod deletion)
   - `View Channels`
   - `Send Messages`
   - `Embed Links`
   - `Read Message History`
   - `Connect`
   - `Speak`
4. Copy the generated URL, open it in your browser, select your server, and authorize Olivia.
   *(Tip: Permission integer **`1099514866710`** covers all the permissions above, or use `Administrator` only in private test servers.)*
5. **Important Role Hierarchy Note**: In your Discord server settings (**Server Settings → Roles**), drag **Olivia's role** above the roles of members she needs to moderate.

### 4. Copy Your Server & Channel IDs
1. In Discord, go to **User Settings → Advanced** and turn on **Developer Mode**.
2. Right-click your server icon → **Copy Server ID** (`GUILD_ID`).
3. Right-click your moderation log channel → **Copy Channel ID** (`MOD_LOG_CHANNEL_ID`).
4. *(Optional)* Right-click your welcome channel → **Copy Channel ID** (`WELCOME_CHANNEL_ID`).

### 5. Install Dependencies
Open a terminal inside the `olivia-bot` folder:

```bash
cd olivia-bot
npm install
```

> **Note for newer npm versions (Node 24+/26+)**: If npm prints a warning that install scripts were skipped for `ffmpeg-static` or `ytdlp-nodejs`, allow and run them so the bundled `ffmpeg` and `yt-dlp` binaries are present:
> ```bash
> npm install-scripts approve ffmpeg-static ytdlp-nodejs
> npm rebuild ffmpeg-static ytdlp-nodejs
> ```

### 6. Configure `.env`
Copy `.env.example` to `.env` and fill in your values:

```bash
# Windows (PowerShell)
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

Edit `.env`:
```env
DISCORD_TOKEN=your_bot_token_here
CLIENT_ID=your_application_client_id_here
GUILD_ID=your_test_server_id_here
MOD_LOG_CHANNEL_ID=your_mod_log_channel_id_here
WELCOME_CHANNEL_ID=
YTDLP_COOKIES_PATH=
YTDLP_BINARY_PATH=
```

*(You can also customize embed colors, inactivity timeouts, default volume, max playlist length, and Auto-Mod defaults in `config.json`.)*

### 7. Register Slash Commands
Deploy to your `GUILD_ID` (updates **instantly**):

```bash
npm run deploy
```

To register commands globally across all servers (takes up to ~1 hour to propagate):

```bash
npm run deploy:global
```

### 8. Start Olivia

```bash
npm start
```

You should see:
- `Olivia is online as Olivia#XXXX across N server(s).`
- `Loaded 18 slash command(s).`
- `yt-dlp ready: ...`
- `FFmpeg ready: ...`

---

## Verification & Syntax Check

Run the built-in syntax check across all source files:

```bash
npm run check
```

---

## Troubleshooting

| Issue | Fix |
| --- | --- |
| `Used disallowed intents` | Enable **Server Members Intent** and **Message Content Intent** under **Bot → Privileged Gateway Intents** in the Developer Portal. |
| Slash commands don't appear | Ensure `GUILD_ID` is set in `.env`, re-run `npm run deploy`, and verify the bot was invited with the `applications.commands` scope. |
| Voice disconnects with code `4017` | Discord requires DAVE E2EE voice encryption. Ensure `@discordjs/voice` (`>=0.19`) and `@snazzah/davey` are installed (`npm ls @snazzah/davey`). |
| YouTube says *"Sign in to confirm you're not a bot"* | Export a Netscape-format `cookies.txt` from a logged-in browser session and set `YTDLP_COOKIES_PATH` in `.env`, or keep `yt-dlp` updated. |
| `/clear` deletes fewer messages than requested | Discord's API blocks bulk deletion of messages older than **14 days**. Olivia skips older messages and reports the count. |
| Auto-Mod isn't deleting messages | Check Olivia's **Manage Messages** permission in that channel, verify Auto-Mod is enabled via `/automod status`, and remember staff with `Manage Messages` or `Administrator` are exempt. |
| Cannot kick/ban/timeout a user | Move Olivia's role **above** the target user's highest role in **Server Settings → Roles**. |

---

## Security Notes
- Never commit `.env` or `YTDLP_COOKIES_PATH` files to version control (`.env` is already listed in `.gitignore`).
- All user-supplied queries passed to `yt-dlp` are placed after `--` to prevent CLI flag injection.
- Moderation records (`data/warnings.json`) and Auto-Mod overrides (`data/automod.json`) are written atomically via temp-file swaps to prevent file corruption.
