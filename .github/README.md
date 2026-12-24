# LANSHOTS.IO - online version

This is the copy (fork) that runs on the internet. Cloudflare takes the game from here, so friends can play day and night without a PC at home. The game itself is made in the original repository (see "forked from" at the top of this page); the full guide with modes, controls, sounds and maps is in [README.md](../README.md).

## Play
Ask the owner of this fork for the link. Everyone opens the same link in a browser, types a name and joins. It works from any network, on PCs, phones and tablets. There is one room, so everybody with the link meets in the same lobby.

Playing at school on one network? Use `start-server.bat` from the original instead: less delay, and it works without internet. That is a separate room.

## Bring in a new version
1. Open this fork on GitHub and click **Sync fork** > **Update branch**.
2. Cloudflare builds and publishes it by itself, usually in a minute or two. This can interrupt a running match.
3. Press Ctrl+Shift+R in the game.

Do not change the game here. Changes made only in this fork can stop "Sync fork" from working; change the original instead. This page is a separate file (`.github/README.md`), so it does not get in the way.

## Settings on Cloudflare
| Setting | Value |
|---|---|
| Project (Worker) name | `lanshots-io-online` |
| Repository, branch | this fork, `main` |
| Build command | empty |
| Deploy command | `npx wrangler deploy` |

`wrangler.jsonc` says `lanshots`; the online version still works under the name above, so leave it.

## Good to know
- The free plan is enough for about 25 hours of play per day, added up over all players. When it is used up, the game stops until 00:00 UTC (5:30 in India).
- Anyone who has the link can join and sees the names of the players. Use a nickname, and do not post the link in public.
- The game has no accounts, chat, ads or tracking, and saves no player data on the server. Your name and settings are kept in your own browser. Cloudflare runs the server, so it sees IP addresses, as every web host does.
- Never put passwords or keys into this repository: everything in it is public.
