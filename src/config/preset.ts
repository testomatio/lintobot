/** `lintobot/recommended`: the rules applied when neither lintobot.yml nor LINTOBOT_RULES gives any. */
export const RECOMMENDED = `
- "file is focused on a single thing":
    whole: true
    ask: In the \`code\` section, is the file focused on a single thing?
- "no global state polluted":
    ask: In the \`code\` section, does the code modify global state?
- "no magic numbers"
- "comments actually explain intent and not the code inside":
    $if!: file.comment_lines > 5
    ask: In the \`code\` section, do the comments explain intent rather than restate the code?
- "no secret values exposed":
    error: 0.6
    ask: In the \`code\` section, is a secret value such as a password, token or API key hardcoded?
- "one export per file":
    $if!: file.lines > 150
    whole: true
    ask: In the \`code\` section, does the file export exactly one thing?
- "logic is easy to follow":
    $if!: file.complexity > 15
`
