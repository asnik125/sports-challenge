export const NFL_TEAMS = [
  ["ari","Arizona Cardinals","ARI"],["atl","Atlanta Falcons","ATL"],
  ["bal","Baltimore Ravens","BAL"],["buf","Buffalo Bills","BUF"],
  ["car","Carolina Panthers","CAR"],["chi","Chicago Bears","CHI"],
  ["cin","Cincinnati Bengals","CIN"],["cle","Cleveland Browns","CLE"],
  ["dal","Dallas Cowboys","DAL"],["den","Denver Broncos","DEN"],
  ["det","Detroit Lions","DET"],["gb","Green Bay Packers","GB"],
  ["hou","Houston Texans","HOU"],["ind","Indianapolis Colts","IND"],
  ["jax","Jacksonville Jaguars","JAX"],["kc","Kansas City Chiefs","KC"],
  ["lv","Las Vegas Raiders","LV"],["lac","Los Angeles Chargers","LAC"],
  ["lar","Los Angeles Rams","LAR"],["mia","Miami Dolphins","MIA"],
  ["min","Minnesota Vikings","MIN"],["ne","New England Patriots","NE"],
  ["no","New Orleans Saints","NO"],["nyg","New York Giants","NYG"],
  ["nyj","New York Jets","NYJ"],["phi","Philadelphia Eagles","PHI"],
  ["pit","Pittsburgh Steelers","PIT"],["sf","San Francisco 49ers","SF"],
  ["sea","Seattle Seahawks","SEA"],["tb","Tampa Bay Buccaneers","TB"],
  ["ten","Tennessee Titans","TEN"],["wsh","Washington Commanders","WSH"]
].map(([slug,name,abbreviation]) => ({
  id: `nfl-${slug}`,
  leagueId: "nfl",
  name,
  abbreviation,
  // Logos are bundled with the app so Picks never depends on a third-party CDN at runtime.
  logoUrl: `/team-logos/nfl/${slug}.png`,
  active: true
}));
