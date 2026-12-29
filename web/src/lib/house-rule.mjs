import fs from "node:fs";
import path from "node:path";

/** The user's own rule for free-text application answers, by its heading in modes/_custom.md. */
export const ANSWERS_RULE = "Application answers";
/** Their rule for cover letters and application emails, and the one for referral requests. */
export const LETTERS_RULE = "Application emails and cover letters";
export const REFERRAL_RULE = "Referral request messages";

/**
 * One "### {title}" section of the user's modes/_custom.md, without its
 * heading, or "" when the file or the section is not there. For prompts that
 * carry the rule themselves because the run may not read other files.
 *
 * @param {string} root the user's data folder
 * @param {string} title how the heading starts
 * @returns {string}
 */
export function houseRule(root, title) {
  let text;
  try {
    text = fs.readFileSync(path.join(root, "modes", "_custom.md"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
  } catch {
    return "";
  }
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.toLowerCase().startsWith(`### ${title.toLowerCase()}`));
  if (start < 0) return "";
  const length = lines.slice(start + 1).findIndex((l) => /^#{1,3}\s/.test(l));
  return lines.slice(start + 1, length < 0 ? undefined : start + 1 + length).join("\n").trim();
}
