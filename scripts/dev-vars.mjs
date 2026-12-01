// Writes a .dev.vars of throwaway local values: a random TOKEN_SECRET and DEV_LOGIN=1, so the page runs outside
// Discord as a test user (?dev=<id>:<name>). Real Discord values go in only when testing inside Discord.
import { randomBytes } from "node:crypto"
import { existsSync, writeFileSync } from "node:fs"

if (existsSync(".dev.vars") && !process.argv.includes("--force")) {
  console.log(".dev.vars exists; pass --force to replace it.")
} else {
  writeFileSync(
    ".dev.vars",
    [`TOKEN_SECRET=${randomBytes(32).toString("hex")}`, "DEV_LOGIN=1", "ADMIN_IDS=900000000000000009", "DISCORD_CLIENT_SECRET=", "DISCORD_BOT_TOKEN=", "BLACKJACK_KEY=local-blackjack-key", ""].join("\n"),
  )
  console.log("Wrote .dev.vars")
}
