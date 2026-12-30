// Draws one square per week, shaded by how many days had a contribution on any account.
// Usage: GITHUB_TOKEN=... node activity.mjs login1,login2 [outDir]
import { writeFile } from "node:fs/promises";

const YEARS = 5;
const WEEKS = 52;
const STEP = 14;
const LEFT = 40;
const TOP = 20;
const LEGEND = ["0", "1-2", "3-4", "5", "6-7"]; // days a week behind each colour, matches levelOf
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const THEMES = {
  light: { text: "#59636e", levels: ["#eff2f5", "#aceebb", "#4ac26b", "#2da44e", "#116329"] },
  dark: { text: "#9198a1", levels: ["#151b23", "#033a16", "#196c2e", "#2ea043", "#56d364"] },
};
const QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) { contributionsCollection(from: $from, to: $to) {
    contributionCalendar { weeks { contributionDays { date contributionCount } } } } } }`;

async function activeDates(login, year) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `bearer ${process.env.GITHUB_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { login, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` } }),
  });
  const body = await res.json();
  const weeks = body.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!res.ok || body.errors || !Array.isArray(weeks)) {
    throw new Error(`GitHub returned no calendar for ${login} in ${year} (HTTP ${res.status})`);
  }
  return weeks.flatMap((w) => w.contributionDays).filter((d) => d.contributionCount > 0).map((d) => d.date);
}

const dayOfYear = (date) => (Date.parse(date) - Date.parse(`${date.slice(0, 4)}-01-01`)) / 86_400_000;
// The year's last day or two join week 52, so every row has the same length.
const weekOf = (date) => Math.min(WEEKS - 1, Math.floor(dayOfYear(date) / 7));
const levelOf = (days) => (days === 0 ? 0 : days <= 2 ? 1 : days <= 4 ? 2 : days === 5 ? 3 : 4);

function draw(rows, today, { text, levels }) {
  const label = (x, y, s) => `<text x="${x}" y="${y}">${s}</text>`;
  const out = MONTHS.map((m, i) => label(LEFT + weekOf(`2023-${String(i + 1).padStart(2, "0")}-01`) * STEP, 12, m));
  rows.forEach(({ year, dates }, r) => {
    const y = TOP + r * STEP;
    const last = String(year) === today.slice(0, 4) ? weekOf(today) : WEEKS - 1;
    const perWeek = Array(last + 1).fill(0);
    for (const d of dates) perWeek[weekOf(d)] += 1;
    out.push(label(0, y + 10, year));
    perWeek.forEach((n, w) => out.push(`<rect x="${LEFT + w * STEP}" y="${y}" width="11" height="11" rx="2" fill="${levels[levelOf(n)]}"/>`));
    out.push(label(LEFT + WEEKS * STEP + 6, y + 10, `${dates.size} day${dates.size === 1 ? "" : "s"}`));
  });
  const legendY = TOP + rows.length * STEP + 12;
  const legendX = LEFT + WEEKS * STEP - LEGEND.length * 46;
  out.push(`<text x="${legendX - 8}" y="${legendY + 10}" text-anchor="end">Active days in a week:</text>`);
  LEGEND.forEach((days, i) => {
    const x = legendX + i * 46;
    out.push(`<rect x="${x}" y="${legendY}" width="11" height="11" rx="2" fill="${levels[i]}"/>`, label(x + 15, legendY + 10, days));
  });
  const [w, h] = [LEFT + WEEKS * STEP + 62, legendY + 16];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">
<title>Active days per week, ${rows.at(-1).year} to ${rows[0].year}</title>
<style>text { font: 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; fill: ${text}; }</style>
${out.join("\n")}
</svg>\n`;
}

const logins = (process.argv[2] ?? "").split(",").filter(Boolean);
if (!logins.length) throw new Error("Usage: node activity.mjs login1,login2 [outDir]");
const outDir = process.argv[3] ?? ".";
const today = new Date().toISOString().slice(0, 10);
const rows = await Promise.all(
  Array.from({ length: YEARS }, (_, i) => Number(today.slice(0, 4)) - i).map(async (year) => ({
    year,
    dates: new Set((await Promise.all(logins.map((l) => activeDates(l, year)))).flat().filter((d) => d <= today)),
  })),
);
await Promise.all(Object.entries(THEMES).map(([name, theme]) => writeFile(`${outDir}/activity-${name}.svg`, draw(rows, today, theme))));
console.log(rows.map((r) => `${r.year}: ${r.dates.size} active days`).join("\n"));
