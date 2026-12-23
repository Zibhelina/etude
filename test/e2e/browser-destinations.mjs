// Match each destination's content, since even an unknown URL can render the Decks shell.
export const routes = {
  start: "Save & study",
  "?library=1": "New deck",
  archive: "Decks you archive appear here.",
  browse: "No cards yet",
  stats: "Your progress starts with one review.",
  notes: "Write your first note.",
  agenda: "New event",
  calendar: "New event",
  types: "Basic",
  settings: "Account & Sync",
  more: "Help",
  market: "Can't reach the Market.",
  study: "All done for now",
  watch: "Nothing to watch",
  agents: "Set up AI",
  etudex: "Set up AI",
  ask: "Set up AI",
};

export const phoneRoutes = {
  ...routes,
  start: "Welcome",
  "?library=1": "Ready for your first deck",
  notes: "Notebook",
  agenda: "Dial",
  calendar: "Dial",
  settings: "Appearance",
  agents: "Etudex is turned off",
  etudex: "Etudex is turned off",
  ask: "Etudex is turned off",
};

export const routeText = (route, phone) => (phone ? phoneRoutes : routes)[route];
